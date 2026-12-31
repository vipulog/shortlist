import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JobScoreDto, PreferencesDto, ScoringStatus } from '@shortlist/contracts';
import express, { type Express } from 'express';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCsrfGuard,
  createErrorHandler,
  createLogger,
  createRequestIdMiddleware,
  loadConfig,
  type AppConfig,
} from '../../src/core/index.js';
import {
  INTERRUPTED_BY_RESTART,
  allocatePageZeroLimits,
  createFreehireClient,
  createIngestionRouter,
  createIngestionService,
  sweepInterruptedRuns,
  withTruncationSentinel,
  type UpsertJobInput,
} from '../../src/modules/ingestion/index.js';
import { upsertDiscoveredJob } from '../../src/modules/jobs/index.js';
import {
  LlmCallError,
  PAUSED_CIRCUIT_OPEN,
  createMatchingService,
  type ActiveResumeInput,
  type JobForScoring,
  type RecordJobScoreInput,
} from '../../src/modules/matching/index.js';
import { createTestPool, resetTestDatabase } from '../helpers/db.js';
import { createTestRequest } from '../helpers/request.js';
import { startStubServer, type StubServer } from '../helpers/stub-server.js';

const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

function buildConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: process.env['TEST_DATABASE_URL']!,
    TEST_DATABASE_URL: process.env['TEST_DATABASE_URL']!,
    LLM_CONCURRENCY: '1',
    ...overrides,
  });
}

function createDbAdapters() {
  async function getPreferences(pool: pg.Pool): Promise<PreferencesDto> {
    const res = await pool.query<{
      target_search_phrases: string[];
      country: string;
      excluded_title_words: string[];
      freehire_source_types: ('ats' | 'company' | 'aggregator')[];
      freehire_open_within_days: number;
      freehire_countries_only: boolean;
      updated_at: Date;
    }>(`SELECT * FROM preferences WHERE id = 1`);
    const row = res.rows[0];
    if (!row) {
      return {
        targetSearchPhrases: [],
        country: 'in',
        excludedTitleWords: [],
        freehireSourceTypes: ['ats', 'company'],
        freehireOpenWithinDays: 14,
        freehireCountriesOnly: false,
        updatedAt: new Date().toISOString(),
        runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
        resumeLimits: {
          maxResumes: 5,
          maxResumeBytes: 5_242_880,
          maxResumePages: 10,
          maxResumeChars: 6000,
        },
      };
    }
    return {
      targetSearchPhrases: row.target_search_phrases,
      country: row.country,
      excludedTitleWords: row.excluded_title_words,
      freehireSourceTypes: row.freehire_source_types,
      freehireOpenWithinDays: row.freehire_open_within_days,
      freehireCountriesOnly: row.freehire_countries_only,
      updatedAt: row.updated_at.toISOString(),
      runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
      resumeLimits: {
        maxResumes: 5,
        maxResumeBytes: 5_242_880,
        maxResumePages: 10,
        maxResumeChars: 6000,
      },
    };
  }

  async function upsertDiscoveredJob(
    pool: pg.Pool,
    input: UpsertJobInput,
  ): Promise<{ jobId: string; created: boolean }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let existingId: string | undefined;
      if (input.externalId) {
        const byExt = await client.query<{ id: string }>(
          `SELECT id FROM jobs WHERE source = $1 AND external_id = $2`,
          [input.source, input.externalId],
        );
        existingId = byExt.rows[0]?.id;
      }
      if (!existingId && input.canonicalUrl) {
        const byUrl = await client.query<{ id: string }>(
          `SELECT id FROM jobs WHERE canonical_url = $1`,
          [input.canonicalUrl],
        );
        existingId = byUrl.rows[0]?.id;
      }
      if (existingId) {
        await client.query(
          `UPDATE jobs SET last_seen_at = now(), apply_url = COALESCE($2, apply_url), posted_at = COALESCE($3, posted_at)
           WHERE id = $1`,
          [existingId, input.applyUrl ?? null, input.postedAt ?? null],
        );
        await client.query('COMMIT');
        return { jobId: existingId, created: false };
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO jobs (source, upstream_source, external_id, canonical_url, apply_url, title, company, location, jd_text, posted_at, ingest_run_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id`,
        [
          input.source,
          input.upstreamSource ?? null,
          input.externalId ?? null,
          input.canonicalUrl ?? null,
          input.applyUrl ?? null,
          input.title,
          input.company,
          input.location ?? '',
          input.jdText,
          input.postedAt ?? null,
          input.ingestRunId ?? null,
        ],
      );
      const jobId = inserted.rows[0]!.id;
      await client.query(`INSERT INTO applications (job_id, status) VALUES ($1, 'new')`, [jobId]);
      await client.query(
        `INSERT INTO application_events (job_id, event_type, to_status) VALUES ($1, 'created', 'new')`,
        [jobId],
      );
      await client.query('COMMIT');
      return { jobId, created: true };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function getActiveResumes(pool: pg.Pool): Promise<ActiveResumeInput[]> {
    const res = await pool.query<{
      id: string;
      label: string;
      sha256: string;
      scrubbed_text: string;
    }>(`SELECT id, label, sha256, scrubbed_text FROM resumes ORDER BY id ASC`);
    return res.rows.map((row) => ({
      id: row.id,
      label: row.label,
      sha256: row.sha256,
      scrubbedText: row.scrubbed_text,
    }));
  }

  async function mapJobRow(pool: pg.Pool, jobId: string): Promise<JobForScoring | null> {
    const res = await pool.query<{
      id: string;
      source: 'freehire' | 'manual';
      title: string;
      company: string;
      location: string;
      jd_text: string;
      scoring_status: ScoringStatus;
      scoring_error: string | null;
      posted_at: Date | null;
      discovered_at: Date;
    }>(`SELECT * FROM jobs WHERE id = $1`, [jobId]);
    const row = res.rows[0];
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      source: row.source,
      title: row.title,
      company: row.company,
      location: row.location,
      jdText: row.jd_text,
      scoringStatus: row.scoring_status,
      scoringError: row.scoring_error,
      postedAt: row.posted_at ? row.posted_at.toISOString() : null,
      discoveredAt: row.discovered_at.toISOString(),
    };
  }

  async function listJobsForScoring(
    pool: pg.Pool,
    statuses: readonly ScoringStatus[],
    limit: number,
  ): Promise<JobForScoring[]> {
    const res = await pool.query<{
      id: string;
      source: 'freehire' | 'manual';
      title: string;
      company: string;
      location: string;
      jd_text: string;
      scoring_status: ScoringStatus;
      scoring_error: string | null;
      posted_at: Date | null;
      discovered_at: Date;
    }>(
      `SELECT id, source, title, company, location, jd_text, scoring_status, scoring_error, posted_at, discovered_at
       FROM jobs
       WHERE scoring_status = ANY($1::text[])
       ORDER BY COALESCE(posted_at, discovered_at) DESC, id DESC
       LIMIT $2`,
      [statuses, limit],
    );
    return res.rows.map((row) => ({
      id: row.id,
      source: row.source,
      title: row.title,
      company: row.company,
      location: row.location,
      jdText: row.jd_text,
      scoringStatus: row.scoring_status,
      scoringError: row.scoring_error,
      postedAt: row.posted_at ? row.posted_at.toISOString() : null,
      discoveredAt: row.discovered_at.toISOString(),
    }));
  }

  async function countJobsByScoringStatus(
    pool: pg.Pool,
    statuses: readonly ScoringStatus[],
  ): Promise<number> {
    const res = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM jobs WHERE scoring_status = ANY($1::text[])`,
      [statuses],
    );
    return Number(res.rows[0]?.count ?? '0');
  }

  async function recordJobScore(pool: pg.Pool, input: RecordJobScoreInput): Promise<JobScoreDto> {
    const insertRes = await pool.query<{
      id: string;
      job_id: string;
      resume_set_hash: string;
      model_id: string;
      prompt_version: string;
      score: number;
      rubric_label: 'Strong' | 'Moderate' | 'Weak';
      recommended_resume_id: string | null;
      recommended_resume_label: string | null;
      reasoning: string;
      min_years_exp: number | null;
      risk_notes: string[];
      input_tokens: number;
      output_tokens: number;
      latency_ms: number;
      created_at: Date;
    }>(
      `INSERT INTO job_scores (
         job_id, resume_set_hash, model_id, prompt_version,
         score, rubric_label, recommended_resume_id, recommended_resume_label,
         reasoning, min_years_exp, risk_notes, input_tokens, output_tokens, latency_ms
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        input.jobId,
        input.resumeSetHash,
        input.modelId,
        input.promptVersion,
        input.score,
        input.rubricLabel,
        input.recommendedResumeId,
        input.recommendedResumeLabel,
        input.reasoning,
        input.minYearsExp,
        input.riskNotes,
        input.inputTokens,
        input.outputTokens,
        input.latencyMs,
      ],
    );
    await pool.query(
      `UPDATE jobs SET scoring_status = 'scored', scoring_error = NULL WHERE id = $1`,
      [input.jobId],
    );
    const row = insertRes.rows[0]!;
    return {
      id: row.id,
      jobId: row.job_id,
      resumeSetHash: row.resume_set_hash,
      modelId: row.model_id,
      promptVersion: row.prompt_version,
      score: row.score,
      rubricLabel: row.rubric_label,
      recommendedResumeId: row.recommended_resume_id,
      recommendedResumeLabel: row.recommended_resume_label,
      reasoning: row.reasoning,
      minYearsExp: row.min_years_exp,
      riskNotes: row.risk_notes,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      latencyMs: row.latency_ms,
      createdAt: row.created_at.toISOString(),
    };
  }

  async function markJobScoringFailed(
    pool: pg.Pool,
    jobId: string,
    errorMessage: string,
  ): Promise<void> {
    await pool.query(
      `UPDATE jobs SET scoring_status = 'failed', scoring_error = $2 WHERE id = $1 AND scoring_status <> 'scored'`,
      [jobId, errorMessage],
    );
  }

  async function setJobsScoringError(
    pool: pg.Pool,
    jobIds: readonly string[],
    scoringError: string | null,
  ): Promise<void> {
    if (jobIds.length === 0) {
      return;
    }
    await pool.query(`UPDATE jobs SET scoring_error = $2 WHERE id = ANY($1::uuid[])`, [
      jobIds,
      scoringError,
    ]);
  }

  return {
    getPreferences,
    upsertDiscoveredJob,
    getActiveResumes,
    getJobForScoring: mapJobRow,
    listJobsForScoring,
    countJobsByScoringStatus,
    recordJobScore,
    markJobScoringFailed,
    setJobsScoringError,
  };
}

function buildTestApp(
  config: AppConfig,
  router: ReturnType<typeof createIngestionRouter>,
): Express {
  const app = express();
  const logger = createLogger(config.secrets);
  app.use(createRequestIdMiddleware());
  app.use(express.json());
  app.use(createCsrfGuard(config.appOrigins));
  app.use('/api/ingest', router);
  app.use(createErrorHandler(logger));
  return app;
}

async function seedPrefs(
  pool: pg.Pool,
  phrases: string[],
  excludedWords: string[] = [],
): Promise<void> {
  await pool.query(
    `INSERT INTO preferences (id, target_search_phrases, excluded_title_words)
     VALUES (1, $1, $2)`,
    [phrases, excludedWords],
  );
}

async function seedResume(pool: pg.Pool): Promise<void> {
  await pool.query(
    `INSERT INTO resumes (label, original_filename, storage_key, sha256, byte_size, extracted_text, scrubbed_text)
     VALUES ('Backend', 'backend.pdf', 'backend.pdf', $1, 1024, 'Go TypeScript PostgreSQL APIs', 'Go TypeScript PostgreSQL APIs')`,
    ['a'.repeat(64)],
  );
}

describe('ingestion integration', () => {
  const pool = createTestPool();
  const adapters = createDbAdapters();
  let freehireStub: StubServer | undefined;
  let llmStub: StubServer | undefined;
  let freehireFixture = '';
  let llmFixture = '';

  beforeAll(async () => {
    freehireFixture = await readFile(path.join(FIXTURES_DIR, 'freehire-search.json'), 'utf8');
    llmFixture = await readFile(path.join(FIXTURES_DIR, 'llm-score.json'), 'utf8');
  });

  beforeEach(async () => {
    await resetTestDatabase(pool);
  });

  afterEach(async () => {
    if (freehireStub) {
      await freehireStub.close();
      freehireStub = undefined;
    }
    if (llmStub) {
      await llmStub.close();
      llmStub = undefined;
    }
    await resetTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces single-active lock (202/409), excludes whole words, dedupes repeats, and drains newest-first with cap', async () => {
    freehireStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const data = JSON.parse(freehireFixture) as { data: Record<string, unknown>[] };
      res.end(
        JSON.stringify({
          data: [
            ...data.data,
            {
              public_slug: 'intern-role-1',
              source: 'lever',
              url: '',
              apply_url: '/api/v1/go/intern-role-1',
              title: 'Software Intern',
              company: 'SkipCo',
              location: 'IN',
              description: 'Internship',
              posted_at: '2026-12-28T10:00:00Z',
            },
            {
              public_slug: 'internal-tools-1',
              source: 'lever',
              url: '',
              apply_url: '/api/v1/go/internal-tools-1',
              title: 'Internal Tools Engineer',
              company: 'KeepCo',
              location: 'IN',
              description: 'Build internal tooling.',
              posted_at: '2026-12-28T12:00:00Z',
            },
          ],
          meta: { total: 4, limit: 100, offset: 0 },
        }),
      );
    });
    llmStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixture);
    });

    await seedPrefs(pool, ['software engineer'], ['intern']);
    await seedResume(pool);

    const config = buildConfig({
      FREEHIRE_BASE_URL: `${freehireStub.baseUrl}/api/v1`,
      LLM_BASE_URL: llmStub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
      MAX_JOBS_SCORED_PER_RUN: '2',
    });
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({
      pool,
      config,
      logger,
      ...adapters,
      sleep: async () => undefined,
    });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      freehireClient: createFreehireClient({
        baseUrl: `${freehireStub.baseUrl}/api/v1`,
        userAgent: config.freehireUserAgent,
        sleep: async () => undefined,
      }),
    });
    const req = createTestRequest(buildTestApp(config, createIngestionRouter(ingestion)));

    const started = await req.post('/api/ingest/runs');
    expect(started.status).toBe(202);
    const runId = started.body.runId as string;

    const busy = await req.post('/api/ingest/runs');
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe('CONFLICT');

    await ingestion.waitForRun(runId);

    const runRes = await req.get(`/api/ingest/runs/${runId}`);
    expect(runRes.status).toBe(200);
    expect(runRes.body.status).toBe('completed');
    expect(runRes.body.counts).toEqual({
      fetched: 4,
      droppedExcluded: 1,
      deduped: 0,
      inserted: 3,
      scored: 2,
      failedScoring: 0,
      deferredBacklog: 1,
    });
    expect(runRes.body.llmCalls).toBe(2);
    expect(runRes.body.llmInputTokens).toBe(2480);
    expect(runRes.body.llmOutputTokens).toBe(192);

    // Confirm newest two non-excluded jobs were scored and the oldest stayed pending.
    const jobsState = await pool.query<{ external_id: string; scoring_status: string }>(
      `SELECT external_id, scoring_status FROM jobs ORDER BY posted_at DESC`,
    );
    expect(jobsState.rows).toEqual([
      { external_id: 'internal-tools-1', scoring_status: 'scored' },
      { external_id: 'software-engineer-go-example-abcd1234', scoring_status: 'scored' },
      { external_id: 'senior-typescript-engineer-acme-efgh5678', scoring_status: 'pending' },
    ]);

    // Repeat run dedupes existing rows and scores the remaining deferred job.
    const secondRun = await req.post('/api/ingest/runs');
    expect(secondRun.status).toBe(202);
    await ingestion.waitForRun(secondRun.body.runId as string);
    const secondDetail = await req.get(`/api/ingest/runs/${secondRun.body.runId}`);
    expect(secondDetail.body.counts).toMatchObject({
      fetched: 4,
      droppedExcluded: 1,
      deduped: 3,
      inserted: 0,
      scored: 1,
      deferredBacklog: 0,
    });
  });

  it('aborts remaining phrases immediately on meta.ignored_params and marks run failed', async () => {
    freehireStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [],
          meta: { total: 0, ignored_params: ['reality'] },
        }),
      );
    });

    await seedPrefs(pool, ['phrase-one', 'phrase-two']);
    const config = buildConfig({
      FREEHIRE_BASE_URL: `${freehireStub.baseUrl}/api/v1`,
    });
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({ pool, config, logger, ...adapters });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      freehireClient: createFreehireClient({
        baseUrl: `${freehireStub.baseUrl}/api/v1`,
        userAgent: config.freehireUserAgent,
        sleep: async () => undefined,
      }),
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    const run = await ingestion.getRunById(runId);
    expect(freehireStub.requests).toHaveLength(1);
    expect(run?.status).toBe('failed');
    expect(run?.errors[0]).toContain('ignored_params=reality');
  });

  it('drains only pending on manual and both pending and failed on retry-failed', async () => {
    llmStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixture);
    });

    await seedPrefs(pool, []);
    await seedResume(pool);
    await pool.query(
      `INSERT INTO jobs (source, title, company, location, jd_text, scoring_status, scoring_error)
       VALUES
         ('manual', 'Pending Job', 'Co', 'IN', 'JD 1', 'pending', NULL),
         ('manual', 'Failed Job', 'Co', 'IN', 'JD 2', 'failed', 'previous error')`,
    );

    const config = buildConfig({
      LLM_BASE_URL: llmStub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
    });
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({ pool, config, logger, ...adapters });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
    });
    const req = createTestRequest(buildTestApp(config, createIngestionRouter(ingestion)));

    const manual = await req.post('/api/ingest/runs');
    expect(manual.status).toBe(202);
    await ingestion.waitForRun(manual.body.runId as string);

    const afterManual = await pool.query<{ title: string; scoring_status: string }>(
      `SELECT title, scoring_status FROM jobs ORDER BY title ASC`,
    );
    expect(afterManual.rows).toEqual([
      { title: 'Failed Job', scoring_status: 'failed' },
      { title: 'Pending Job', scoring_status: 'scored' },
    ]);

    const retry = await req.post('/api/ingest/runs/retry-failed');
    expect(retry.status).toBe(202);
    await ingestion.waitForRun(retry.body.runId as string);

    const afterRetry = await pool.query<{ title: string; scoring_status: string }>(
      `SELECT title, scoring_status FROM jobs ORDER BY title ASC`,
    );
    expect(afterRetry.rows).toEqual([
      { title: 'Failed Job', scoring_status: 'scored' },
      { title: 'Pending Job', scoring_status: 'scored' },
    ]);
  });

  it('records zero-resume note while keeping jobs pending and marks circuit-breaker pause', async () => {
    freehireStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(freehireFixture);
    });
    llmStub = await startStubServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'bad key secret-token-xyz' } }));
    });

    await seedPrefs(pool, ['engineer']);
    const config = buildConfig({
      FREEHIRE_BASE_URL: `${freehireStub.baseUrl}/api/v1`,
      LLM_BASE_URL: llmStub.baseUrl,
      LLM_API_KEY: 'secret-token-xyz',
      LLM_MODEL: 'stub-model',
    });
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({
      pool,
      config,
      logger,
      ...adapters,
      sleep: async () => undefined,
    });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      freehireClient: createFreehireClient({
        baseUrl: `${freehireStub.baseUrl}/api/v1`,
        userAgent: config.freehireUserAgent,
        sleep: async () => undefined,
      }),
    });

    const first = await ingestion.startRun('manual');
    await ingestion.waitForRun(first.runId);
    const firstRun = await ingestion.getRunById(first.runId);
    expect(firstRun?.status).toBe('partial');
    expect(firstRun?.errors[0]).toContain('no active resumes');
    expect(llmStub.requests).toHaveLength(0);

    await seedResume(pool);
    const second = await ingestion.startRun('retry_failed');
    await ingestion.waitForRun(second.runId);
    const secondRun = await ingestion.getRunById(second.runId);
    expect(secondRun?.status).toBe('failed');
    expect(secondRun?.errors.join(' ')).not.toContain('secret-token-xyz');

    const jobs = await pool.query<{ scoring_status: string; scoring_error: string | null }>(
      `SELECT scoring_status, scoring_error FROM jobs`,
    );
    expect(jobs.rows).toEqual([
      { scoring_status: 'pending', scoring_error: PAUSED_CIRCUIT_OPEN },
      { scoring_status: 'pending', scoring_error: PAUSED_CIRCUIT_OPEN },
    ]);
  });

  it('sweepInterruptedRuns fails only running ingest_runs and leaves pending jobs untouched', async () => {
    const jobRes = await pool.query<{ id: string }>(
      `INSERT INTO jobs (source, title, company, location, jd_text, scoring_status)
       VALUES ('manual', 'Pending Role', 'Co', 'IN', 'JD', 'pending')
       RETURNING id`,
    );
    await pool.query(
      `INSERT INTO ingest_runs (trigger, status, counts_json)
       VALUES ('manual', 'running', '{"fetched":0,"droppedExcluded":0,"deduped":0,"inserted":0,"scored":0,"failedScoring":0,"deferredBacklog":0}'::jsonb)`,
    );

    const swept = await sweepInterruptedRuns(pool);
    expect(swept).toBe(1);

    const runRes = await pool.query<{
      status: string;
      errors_json: string[];
      finished_at: Date | null;
    }>(`SELECT status, errors_json, finished_at FROM ingest_runs`);
    expect(runRes.rows[0]?.status).toBe('failed');
    expect(runRes.rows[0]?.finished_at).not.toBeNull();
    expect(runRes.rows[0]?.errors_json).toContain(INTERRUPTED_BY_RESTART);

    const jobRow = await pool.query<{ scoring_status: string; scoring_error: string | null }>(
      `SELECT scoring_status, scoring_error FROM jobs WHERE id = $1`,
      [jobRes.rows[0]!.id],
    );
    expect(jobRow.rows[0]).toEqual({ scoring_status: 'pending', scoring_error: null });
  });

  it('returns 400 on invalid run UUID and 404 on unknown run ID', async () => {
    const config = buildConfig();
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({ pool, config, logger, ...adapters });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
    });
    const req = createTestRequest(buildTestApp(config, createIngestionRouter(ingestion)));

    const bad = await req.get('/api/ingest/runs/not-a-uuid');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await req.get('/api/ingest/runs/11111111-1111-4111-8111-111111111111');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('allocates MAX_FETCHED_PER_RUN fairly across 12 phrases with zero starvation and keeps status completed', async () => {
    expect(allocatePageZeroLimits(12, 500)).toEqual([
      42, 42, 42, 42, 42, 42, 42, 42, 41, 41, 41, 41,
    ]);

    const phrases = Array.from({ length: 12 }, (_, i) => `phrase-${i + 1}`);
    const seenLimits: Array<{ phrase: string; limit: number; offset: number }> = [];

    freehireStub = await startStubServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const phrase = url.searchParams.get('q') ?? '';
      const limit = Number(url.searchParams.get('limit') ?? '100');
      const offset = Number(url.searchParams.get('offset') ?? '0');
      seenLimits.push({ phrase, limit, offset });

      const items = Array.from({ length: limit }, (_, idx) => ({
        public_slug: `${phrase}-job-${offset + idx}`,
        source: 'greenhouse',
        url: '',
        apply_url: `/api/v1/go/${phrase}-job-${offset + idx}`,
        title: `Engineer ${phrase} ${offset + idx}`,
        company: 'Acme',
        location: 'IN',
        description: 'Build reliable services.',
        posted_at: '2026-12-28T00:00:00Z',
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: items, meta: { total: 200, limit, offset } }));
    });
    llmStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixture);
    });

    await seedPrefs(pool, phrases, []);
    await seedResume(pool);

    const config = buildConfig({
      FREEHIRE_BASE_URL: `${freehireStub.baseUrl}/api/v1`,
      LLM_BASE_URL: llmStub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
      MAX_PAGES_PER_PHRASE: '3',
      MAX_FETCHED_PER_RUN: '500',
      MAX_JOBS_SCORED_PER_RUN: '1',
    });
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({
      pool,
      config,
      logger,
      ...adapters,
      sleep: async () => undefined,
    });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      freehireClient: createFreehireClient({
        baseUrl: `${freehireStub.baseUrl}/api/v1`,
        userAgent: config.freehireUserAgent,
        sleep: async () => undefined,
      }),
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    const run = await ingestion.getRunById(runId);
    expect(seenLimits).toHaveLength(12);
    expect(seenLimits.map((entry) => entry.limit)).toEqual([
      42, 42, 42, 42, 42, 42, 42, 42, 41, 41, 41, 41,
    ]);
    expect(seenLimits.every((entry) => entry.offset === 0)).toBe(true);
    expect(run?.status).toBe('completed');
    expect(run?.errors).toEqual([]);
    expect(run?.counts.fetched).toBe(500);
    expect(run?.fetchCapped).toBe(true);
    expect(run?.counts.inserted).toBe(500);
    expect(run?.counts.scored).toBe(1);
    expect(run?.counts.deferredBacklog).toBe(499);
  });

  it('stores null canonical_url for malformed freehire item.url and still ingests valid siblings through canonicalizeOptionalUrl', async () => {
    freehireStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            {
              public_slug: 'malformed-url-slug',
              source: 'lever',
              url: 'not-a-url',
              apply_url: '/api/v1/go/malformed-url-slug',
              title: 'Malformed URL Engineer',
              company: 'BadUrlCo',
              location: 'IN',
              description: 'JD 1',
              posted_at: '2026-12-28T10:00:00Z',
            },
            {
              public_slug: 'valid-url-slug',
              source: 'greenhouse',
              url: 'https://www.boards.greenhouse.io/acme/jobs/42/?utm_source=freehire',
              apply_url: '/api/v1/go/valid-url-slug',
              title: 'Valid URL Engineer',
              company: 'GoodUrlCo',
              location: 'IN',
              description: 'JD 2',
              posted_at: '2026-12-28T11:00:00Z',
            },
          ],
          meta: { total: 2, limit: 100, offset: 0 },
        }),
      );
    });
    llmStub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixture);
    });

    await seedPrefs(pool, ['engineer']);
    await seedResume(pool);

    const config = buildConfig({
      FREEHIRE_BASE_URL: `${freehireStub.baseUrl}/api/v1`,
      LLM_BASE_URL: llmStub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
    });
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({
      pool,
      config,
      logger,
      ...adapters,
      sleep: async () => undefined,
    });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      upsertDiscoveredJob,
      scoreBatch: matching.scoreBatch,
      freehireClient: createFreehireClient({
        baseUrl: `${freehireStub.baseUrl}/api/v1`,
        userAgent: config.freehireUserAgent,
        sleep: async () => undefined,
      }),
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    const run = await ingestion.getRunById(runId);
    expect(run?.status).toBe('completed');
    expect(run?.errors).toEqual([]);
    expect(run?.counts.inserted).toBe(2);

    const rows = await pool.query<{ external_id: string; canonical_url: string | null }>(
      `SELECT external_id, canonical_url FROM jobs ORDER BY external_id ASC`,
    );
    expect(rows.rows).toEqual([
      { external_id: 'malformed-url-slug', canonical_url: null },
      {
        external_id: 'valid-url-slug',
        canonical_url: 'https://boards.greenhouse.io/acme/jobs/42',
      },
    ]);
  });

  it('counts both pending and failed jobs in deferredBacklog when retry_failed aborts', async () => {
    await seedPrefs(pool, []);
    await pool.query(
      `INSERT INTO jobs (source, title, company, location, jd_text, scoring_status, scoring_error)
       VALUES
         ('manual', 'Pending Role', 'Co', 'IN', 'JD 1', 'pending', NULL),
         ('manual', 'Failed Role', 'Co', 'IN', 'JD 2', 'failed', 'previous error'),
         ('manual', 'Scored Role', 'Co', 'IN', 'JD 3', 'scored', NULL)`,
    );

    const config = buildConfig();
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({ pool, config, logger, ...adapters });
    const shutdown = new AbortController();
    shutdown.abort();
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      shutdownSignal: shutdown.signal,
    });

    const { runId } = await ingestion.startRun('retry_failed');
    await ingestion.waitForRun(runId);

    const run = await ingestion.getRunById(runId);
    expect(run?.status).toBe('failed');
    expect(run?.counts.deferredBacklog).toBe(2);
    expect(run?.errors).toEqual(['Run interrupted during shutdown']);
  });

  it('records shutdown error when manual run with empty phrases starts pre-aborted', async () => {
    await seedPrefs(pool, []);
    const config = buildConfig();
    const logger = createLogger(config.secrets);
    const matching = createMatchingService({ pool, config, logger, ...adapters });
    const shutdown = new AbortController();
    shutdown.abort();
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      shutdownSignal: shutdown.signal,
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    const run = await ingestion.getRunById(runId);
    expect(run?.status).toBe('failed');
    expect(run?.errors).toEqual(['Run interrupted during shutdown']);
  });

  it('records a single shutdown error when concurrent batch scoring aborts mid-run', async () => {
    await seedPrefs(pool, []);
    await seedResume(pool);
    await pool.query(
      `INSERT INTO jobs (source, title, company, location, jd_text, scoring_status)
       VALUES
         ('manual', 'Abort Job 1', 'Co', 'IN', 'JD 1', 'pending'),
         ('manual', 'Abort Job 2', 'Co', 'IN', 'JD 2', 'pending'),
         ('manual', 'Abort Job 3', 'Co', 'IN', 'JD 3', 'pending')`,
    );

    const config = buildConfig({ LLM_CONCURRENCY: '3' });
    const logger = createLogger(config.secrets);
    const shutdown = new AbortController();
    let inFlight = 0;
    let releaseAll!: () => void;
    const allStarted = new Promise<void>((resolve) => {
      releaseAll = resolve;
    });
    const matching = createMatchingService({
      pool,
      config,
      logger,
      ...adapters,
      llmClient: {
        model: 'stub-model',
        scorePrompt: async () => {
          inFlight += 1;
          if (inFlight === 3) {
            shutdown.abort();
            releaseAll();
          }
          await allStarted;
          throw new LlmCallError('aborted', 'request aborted');
        },
      },
    });
    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      scoreBatch: matching.scoreBatch,
      shutdownSignal: shutdown.signal,
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    const run = await ingestion.getRunById(runId);
    expect(run?.status).toBe('failed');
    expect(run?.errors).toEqual(['Scoring interrupted during shutdown']);
  });

  it('keeps trailing truncation sentinel last in sweepInterruptedRuns and singularizes count of 1', async () => {
    expect(withTruncationSentinel(['err 1'], 1)).toEqual([
      'err 1',
      '... (1 additional error truncated)',
    ]);
    expect(withTruncationSentinel(['err 1'], 2)).toEqual([
      'err 1',
      '... (2 additional errors truncated)',
    ]);

    const fiftyErrors = Array.from({ length: 50 }, (_, idx) => `err-${idx + 1}`);
    const runEmpty = await pool.query<{ id: string }>(
      `INSERT INTO ingest_runs (trigger, status, counts_json, errors_json)
       VALUES ('manual', 'running', '{}'::jsonb, '[]'::jsonb) RETURNING id`,
    );
    await sweepInterruptedRuns(pool);
    const sweptEmpty = await pool.query<{ errors_json: string[] }>(
      `SELECT errors_json FROM ingest_runs WHERE id = $1`,
      [runEmpty.rows[0]!.id],
    );
    expect(sweptEmpty.rows[0]?.errors_json).toEqual(['interrupted_by_restart']);

    const runNormal = await pool.query<{ id: string }>(
      `INSERT INTO ingest_runs (trigger, status, counts_json, errors_json)
       VALUES ('manual', 'running', '{}'::jsonb, $1::jsonb) RETURNING id`,
      [JSON.stringify(['prior error'])],
    );
    await sweepInterruptedRuns(pool);
    const sweptNormal = await pool.query<{ errors_json: string[] }>(
      `SELECT errors_json FROM ingest_runs WHERE id = $1`,
      [runNormal.rows[0]!.id],
    );
    expect(sweptNormal.rows[0]?.errors_json).toEqual(['prior error', 'interrupted_by_restart']);

    const runCappedPlural = await pool.query<{ id: string }>(
      `INSERT INTO ingest_runs (trigger, status, counts_json, errors_json)
       VALUES ('manual', 'running', '{}'::jsonb, $1::jsonb) RETURNING id`,
      [JSON.stringify([...fiftyErrors, '... (2 additional errors truncated)'])],
    );
    await sweepInterruptedRuns(pool);
    const sweptCappedPlural = await pool.query<{ errors_json: string[] }>(
      `SELECT errors_json FROM ingest_runs WHERE id = $1`,
      [runCappedPlural.rows[0]!.id],
    );
    expect(sweptCappedPlural.rows[0]?.errors_json).toHaveLength(52);
    expect(sweptCappedPlural.rows[0]?.errors_json[50]).toBe('interrupted_by_restart');
    expect(sweptCappedPlural.rows[0]?.errors_json[51]).toBe('... (2 additional errors truncated)');

    const runCappedSingular = await pool.query<{ id: string }>(
      `INSERT INTO ingest_runs (trigger, status, counts_json, errors_json)
       VALUES ('manual', 'running', '{}'::jsonb, $1::jsonb) RETURNING id`,
      [JSON.stringify([...fiftyErrors, '... (1 additional error truncated)'])],
    );
    await sweepInterruptedRuns(pool);
    const sweptCappedSingular = await pool.query<{ errors_json: string[] }>(
      `SELECT errors_json FROM ingest_runs WHERE id = $1`,
      [runCappedSingular.rows[0]!.id],
    );
    expect(sweptCappedSingular.rows[0]?.errors_json).toHaveLength(52);
    expect(sweptCappedSingular.rows[0]?.errors_json[50]).toBe('interrupted_by_restart');
    expect(sweptCappedSingular.rows[0]?.errors_json[51]).toBe('... (1 additional error truncated)');
  });

  it('appends a single 51st truncation sentinel across progress and finalize when errors exceed 50', async () => {
    freehireStub = await startStubServer((_req, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream error' }));
    });

    const phrases = Array.from({ length: 52 }, (_, i) => `failing-phrase-${i + 1}`);
    await seedPrefs(pool, phrases);
    await pool.query(
      `INSERT INTO jobs (source, title, company, location, jd_text, scoring_status)
       VALUES ('manual', 'Pending Role', 'Co', 'IN', 'JD 1', 'pending')`,
    );

    const config = buildConfig({
      FREEHIRE_BASE_URL: `${freehireStub.baseUrl}/api/v1`,
      MAX_PAGES_PER_PHRASE: '1',
    });
    const logger = createLogger(config.secrets);
    let progressErrors: string[] = [];

    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      freehireClient: createFreehireClient({
        baseUrl: `${freehireStub.baseUrl}/api/v1`,
        userAgent: config.freehireUserAgent,
        sleep: async () => undefined,
      }),
      scoreBatch: async () => {
        const snapshot = await pool.query<{ errors_json: string[] }>(
          `SELECT errors_json FROM ingest_runs ORDER BY started_at DESC LIMIT 1`,
        );
        progressErrors = snapshot.rows[0]?.errors_json ?? [];
        return {
          scored: 0,
          failedScoring: 3,
          llmCalls: 3,
          llmInputTokens: 0,
          llmOutputTokens: 0,
          errors: ['score err 1', 'score err 2', 'score err 3'],
          suppressedErrors: 4,
          breakerOpened: false,
          aborted: false,
          skippedReason: null,
        };
      },
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    expect(progressErrors).toHaveLength(51);
    expect(progressErrors[50]).toBe('... (2 additional errors truncated)');

    const run = await ingestion.getRunById(runId);
    expect(run?.status).toBe('failed');
    expect(run?.errors).toHaveLength(51);
    expect(run?.errors[50]).toBe('... (9 additional errors truncated)');
  });

  it('persists returned providerRequests when a custom client omits onProviderRequest', async () => {
    await seedPrefs(pool, ['backend']);
    const seenOffsets: number[] = [];
    const config = buildConfig({ MAX_PAGES_PER_PHRASE: '2', MAX_FETCHED_PER_RUN: '10' });
    const logger = createLogger(config.secrets);

    const ingestion = createIngestionService({
      pool,
      config,
      logger,
      ...adapters,
      freehireClient: {
        searchPhrase: async (params) => {
          const offset = params.offset ?? 0;
          seenOffsets.push(offset);
          return {
            jobs: [],
            providerRequests: [
              {
                phrase: params.phrase,
                page: params.page ?? 0,
                offset,
                status: 200,
                durationMs: 12,
                returned: 10,
                total: 25,
              },
            ],
          };
        },
      },
      scoreBatch: async () => ({
        scored: 0,
        failedScoring: 0,
        llmCalls: 0,
        llmInputTokens: 0,
        llmOutputTokens: 0,
        errors: [],
        suppressedErrors: 0,
        breakerOpened: false,
        aborted: false,
        skippedReason: null,
      }),
    });

    const { runId } = await ingestion.startRun('manual');
    await ingestion.waitForRun(runId);

    expect(seenOffsets).toEqual([0, 10]);
    const run = await ingestion.getRunById(runId);
    expect(run?.status).toBe('completed');
    expect(run?.providerRequests).toHaveLength(2);
    expect(run?.providerRequests.map((entry) => entry.offset)).toEqual([0, 10]);
  });
});
