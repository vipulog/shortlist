import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROMPT_VERSION, type JobScoreDto } from '@shortlist/contracts';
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
  PAUSED_CIRCUIT_OPEN,
  computeResumeSetHash,
  createMatchingRouter,
  createMatchingService,
  isScoreStale,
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
    LLM_CONCURRENCY: '2',
    ...overrides,
  });
}

function createDbAdapters() {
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

  async function getJobForScoring(pool: pg.Pool, jobId: string): Promise<JobForScoring | null> {
    const res = await pool.query<{
      id: string;
      source: 'freehire' | 'manual';
      title: string;
      company: string;
      location: string;
      jd_text: string;
      scoring_status: 'pending' | 'scored' | 'failed';
      scoring_error: string | null;
      posted_at: Date | null;
      discovered_at: Date;
    }>(
      `SELECT id, source, title, company, location, jd_text, scoring_status, scoring_error, posted_at, discovered_at
       FROM jobs WHERE id = $1`,
      [jobId],
    );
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

  async function recordJobScore(pool: pg.Pool, input: RecordJobScoreInput): Promise<JobScoreDto> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const insertRes = await client.query<{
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
      await client.query(
        `UPDATE jobs SET scoring_status = 'scored', scoring_error = NULL WHERE id = $1`,
        [input.jobId],
      );
      await client.query('COMMIT');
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
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function markJobScoringFailed(
    pool: pg.Pool,
    jobId: string,
    errorMessage: string,
  ): Promise<void> {
    await pool.query(
      `UPDATE jobs
       SET scoring_status = 'failed', scoring_error = $2
       WHERE id = $1 AND scoring_status <> 'scored'`,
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
    getActiveResumes,
    getJobForScoring,
    recordJobScore,
    markJobScoringFailed,
    setJobsScoringError,
  };
}

function buildTestApp(config: AppConfig, router: ReturnType<typeof createMatchingRouter>): Express {
  const app = express();
  const logger = createLogger(config.secrets);
  app.use(createRequestIdMiddleware());
  app.use(express.json());
  app.use(createCsrfGuard(config.appOrigins));
  app.use('/api/jobs', router);
  app.use(createErrorHandler(logger));
  return app;
}

async function seedResume(pool: pg.Pool, label: string, sha: string, text: string) {
  const res = await pool.query<{ id: string }>(
    `INSERT INTO resumes (label, original_filename, storage_key, sha256, byte_size, extracted_text, scrubbed_text)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     RETURNING id`,
    [label, `${label}.pdf`, `${sha.slice(0, 12)}.pdf`, sha, 1024, text],
  );
  return res.rows[0]!.id;
}

async function seedJob(pool: pg.Pool, title: string, scoringStatus = 'pending') {
  const res = await pool.query<{ id: string }>(
    `INSERT INTO jobs (source, title, company, location, jd_text, scoring_status)
     VALUES ('manual', $1, 'Acme Corp', 'Bengaluru', 'TypeScript PostgreSQL Express API role.', $2)
     RETURNING id`,
    [title, scoringStatus],
  );
  const jobId = res.rows[0]!.id;
  await pool.query(`INSERT INTO applications (job_id, status) VALUES ($1, 'new')`, [jobId]);
  return jobId;
}

async function seedRunningIngestRun(pool: pg.Pool) {
  await pool.query(
    `INSERT INTO ingest_runs (trigger, status, counts_json)
     VALUES ('manual', 'running', $1::jsonb)`,
    [
      JSON.stringify({
        fetched: 0,
        droppedExcluded: 0,
        deduped: 0,
        inserted: 0,
        scored: 0,
        failedScoring: 0,
        deferredBacklog: 0,
      }),
    ],
  );
}

describe('matching integration', () => {
  const pool = createTestPool();
  const adapters = createDbAdapters();
  let stub: StubServer | undefined;
  let fixtureText = '';

  beforeAll(async () => {
    fixtureText = await readFile(path.join(FIXTURES_DIR, 'llm-score.json'), 'utf8');
  });

  beforeEach(async () => {
    await resetTestDatabase(pool);
  });

  afterEach(async () => {
    if (stub) {
      await stub.close();
      stub = undefined;
    }
    await resetTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('returns 400 invalid UUID, 404 missing job, 409 active run, 409 zero resumes, and 503 unconfigured LLM', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixtureText);
    });

    const configured = buildConfig({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
    });
    const service = createMatchingService({
      pool,
      config: configured,
      logger: createLogger(configured.secrets),
      ...adapters,
      sleep: async () => undefined,
    });
    const req = createTestRequest(buildTestApp(configured, createMatchingRouter(service)));

    const badId = await req.post('/api/jobs/not-a-uuid/rescore');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await req.post('/api/jobs/11111111-1111-4111-8111-111111111111/rescore');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const jobId = await seedJob(pool, 'Backend Engineer');

    const zeroResumes = await req.post(`/api/jobs/${jobId}/rescore`);
    expect(zeroResumes.status).toBe(409);
    expect(zeroResumes.body.error.code).toBe('CONFLICT');

    await seedResume(pool, 'Backend', 'a'.repeat(64), 'Built APIs with Node.js and PostgreSQL.');
    await seedRunningIngestRun(pool);

    const activeRun = await req.post(`/api/jobs/${jobId}/rescore`);
    expect(activeRun.status).toBe(409);
    expect(activeRun.body.error.code).toBe('CONFLICT');

    const unconfigured = buildConfig();
    const unconfiguredService = createMatchingService({
      pool,
      config: unconfigured,
      logger: createLogger(unconfigured.secrets),
      ...adapters,
    });
    const unconfiguredReq = createTestRequest(
      buildTestApp(unconfigured, createMatchingRouter(unconfiguredService)),
    );
    await pool.query(`DELETE FROM ingest_runs`);

    const llmMissing = await unconfiguredReq.post(`/api/jobs/${jobId}/rescore`);
    expect(llmMissing.status).toBe(503);
    expect(llmMissing.body.error.code).toBe('LLM_UNAVAILABLE');
  });

  it('appends job_scores on rescore and preserves scored status on subsequent failure', async () => {
    let shouldFail = false;
    stub = await startStubServer((_req, res) => {
      if (shouldFail) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'upstream bad gateway' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixtureText);
    });

    const config = buildConfig({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
    });
    const service = createMatchingService({
      pool,
      config,
      logger: createLogger(config.secrets),
      ...adapters,
      sleep: async () => undefined,
    });
    const req = createTestRequest(buildTestApp(config, createMatchingRouter(service)));

    const resumeId = await seedResume(
      pool,
      'Backend',
      'a'.repeat(64),
      'Built Node.js APIs and PostgreSQL migrations.',
    );
    const jobId = await seedJob(pool, 'Senior Backend Engineer');

    const first = await req.post(`/api/jobs/${jobId}/rescore`);
    expect(first.status).toBe(200);
    expect(first.body.score).toBe(82);
    expect(first.body.recommendedResumeId).toBe(resumeId);
    expect(first.body.recommendedResumeLabel).toBe('Backend');

    const second = await req.post(`/api/jobs/${jobId}/rescore`);
    expect(second.status).toBe(200);

    const scoreRows = await pool.query(`SELECT id FROM job_scores WHERE job_id = $1`, [jobId]);
    expect(scoreRows.rowCount).toBe(2);

    shouldFail = true;
    const failedRescore = await req.post(`/api/jobs/${jobId}/rescore`);
    expect([502, 503]).toContain(failedRescore.status);
    expect(failedRescore.body.error.code).toBe('LLM_UNAVAILABLE');

    const jobRow = await pool.query<{ scoring_status: string }>(
      `SELECT scoring_status FROM jobs WHERE id = $1`,
      [jobId],
    );
    expect(jobRow.rows[0]?.scoring_status).toBe('scored');
  });

  it('marks pending job as failed on manual rescore failure', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'service unavailable' } }));
    });

    const config = buildConfig({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
    });
    const service = createMatchingService({
      pool,
      config,
      logger: createLogger(config.secrets),
      ...adapters,
      sleep: async () => undefined,
    });
    const req = createTestRequest(buildTestApp(config, createMatchingRouter(service)));

    await seedResume(pool, 'Backend', 'a'.repeat(64), 'Node.js APIs and SQL.');
    const jobId = await seedJob(pool, 'Pending Engineer');

    const res = await req.post(`/api/jobs/${jobId}/rescore`);
    expect(res.status).toBe(503);

    const jobRow = await pool.query<{ scoring_status: string; scoring_error: string | null }>(
      `SELECT scoring_status, scoring_error FROM jobs WHERE id = $1`,
      [jobId],
    );
    expect(jobRow.rows[0]?.scoring_status).toBe('failed');
    expect(jobRow.rows[0]?.scoring_error).toBeTruthy();
  });

  it('computes isStale across resumeSetHash, modelId, and promptVersion while ignoring label edits', async () => {
    const config = buildConfig({
      LLM_BASE_URL: 'http://127.0.0.1:9999/v1',
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'model-v1',
    });
    const service = createMatchingService({
      pool,
      config,
      logger: createLogger(config.secrets),
      ...adapters,
    });

    const resumeId = await seedResume(pool, 'Original Label', 'c'.repeat(64), 'TypeScript systems');
    const context = await service.getScoringContext();
    expect(context).toEqual({
      resumeSetHash: computeResumeSetHash([{ id: resumeId, sha256: 'c'.repeat(64) }]),
      modelId: 'model-v1',
      promptVersion: PROMPT_VERSION,
    });

    const freshScore = {
      resumeSetHash: context!.resumeSetHash,
      modelId: 'model-v1',
      promptVersion: PROMPT_VERSION,
    };
    expect(isScoreStale(freshScore, context)).toBe(false);
    expect(isScoreStale({ ...freshScore, modelId: 'model-old' }, context)).toBe(true);
    expect(isScoreStale({ ...freshScore, promptVersion: 'v0' }, context)).toBe(true);

    await pool.query(`UPDATE resumes SET label = 'Renamed Label' WHERE id = $1`, [resumeId]);
    const renamedContext = await service.getScoringContext();
    expect(isScoreStale(freshScore, renamedContext)).toBe(false);

    await pool.query(`UPDATE resumes SET sha256 = $2 WHERE id = $1`, [resumeId, 'd'.repeat(64)]);
    const replacedContext = await service.getScoringContext();
    expect(isScoreStale(freshScore, replacedContext)).toBe(true);
  });

  it('opens circuit breaker on 401 and pauses remaining batch jobs as pending', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'bad api key secret-val-999' } }));
    });

    const config = buildConfig({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'secret-val-999',
      LLM_MODEL: 'stub-model',
      LLM_CONCURRENCY: '1',
    });
    const service = createMatchingService({
      pool,
      config,
      logger: createLogger(config.secrets),
      ...adapters,
      sleep: async () => undefined,
    });

    await seedResume(pool, 'Backend', 'a'.repeat(64), 'TypeScript APIs');
    const job1Id = await seedJob(pool, 'Role 1');
    const job2Id = await seedJob(pool, 'Role 2');
    const job1 = (await adapters.getJobForScoring(pool, job1Id))!;
    const job2 = (await adapters.getJobForScoring(pool, job2Id))!;

    const batch = await service.scoreBatch([job1, job2]);
    expect(batch.breakerOpened).toBe(true);
    expect(batch.llmCalls).toBe(1);
    expect(batch.errors.join(' ')).not.toContain('secret-val-999');

    const rows = await pool.query<{ scoring_status: string; scoring_error: string | null }>(
      `SELECT scoring_status, scoring_error FROM jobs WHERE id = ANY($1::uuid[]) ORDER BY title ASC`,
      [[job1Id, job2Id]],
    );
    expect(rows.rows).toEqual([
      { scoring_status: 'pending', scoring_error: PAUSED_CIRCUIT_OPEN },
      { scoring_status: 'pending', scoring_error: PAUSED_CIRCUIT_OPEN },
    ]);
  });

  it('skips batch scoring when zero resumes exist and skips inline scoring during active run', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixtureText);
    });

    const config = buildConfig({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
    });
    const service = createMatchingService({
      pool,
      config,
      logger: createLogger(config.secrets),
      ...adapters,
    });

    const jobId = await seedJob(pool, 'Role Without Resumes');
    const job = (await adapters.getJobForScoring(pool, jobId))!;
    const batch = await service.scoreBatch([job]);
    expect(batch.skippedReason).toBe('no_resumes');
    expect(batch.llmCalls).toBe(0);
    expect(stub.requests).toHaveLength(0);

    await seedResume(pool, 'Backend', 'a'.repeat(64), 'TypeScript APIs');
    await seedRunningIngestRun(pool);
    const inlineWhileBusy = await service.scoreJobIfIdle(jobId);
    expect(inlineWhileBusy).toBeNull();
    expect(stub.requests).toHaveLength(0);

    await pool.query(`DELETE FROM ingest_runs`);
    const inlineWhenIdle = await service.scoreJobIfIdle(jobId);
    expect(inlineWhenIdle?.score).toBe(82);
  });

  it('caps batch errors at 50 and reports overflow in suppressedErrors', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'bad prompt payload' } }));
    });

    const config = buildConfig({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'test-key-1234',
      LLM_MODEL: 'stub-model',
      LLM_CONCURRENCY: '2',
    });
    const service = createMatchingService({
      pool,
      config,
      logger: createLogger(config.secrets),
      ...adapters,
      sleep: async () => undefined,
    });

    await seedResume(pool, 'Backend', 'a'.repeat(64), 'TypeScript APIs');
    const jobs: JobForScoring[] = [];
    for (let i = 0; i < 52; i += 1) {
      const id = await seedJob(pool, `Bad Request Role ${i}`);
      jobs.push((await adapters.getJobForScoring(pool, id))!);
    }

    const batch = await service.scoreBatch(jobs);
    expect(batch.failedScoring).toBe(52);
    expect(batch.errors).toHaveLength(50);
    expect(batch.suppressedErrors).toBe(2);
  });
});
