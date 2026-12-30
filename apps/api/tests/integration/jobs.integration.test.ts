import {
  PROMPT_VERSION,
  jobDetailSchema,
  jobListResponseSchema,
  manualJobRequestSchema,
} from '@shortlist/contracts';
import express, { type Express } from 'express';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createCsrfGuard, createErrorHandler, createLogger } from '../../src/core/index.js';
import {
  countJobsByScoringStatus,
  createJobsRouter,
  getJobForScoring,
  ingestManualJob,
  isTitleExcluded,
  listJobsForScoring,
  markJobScoringFailed,
  recordJobScore,
  setJobsScoringError,
  upsertDiscoveredJob,
  type ScoringContext,
} from '../../src/modules/jobs/index.js';
import { createTestPool, resetTestDatabase } from '../helpers/db.js';
import { createTestRequest } from '../helpers/request.js';

function createTestApp(
  pool: pg.Pool,
  getScoringContext?: () => Promise<ScoringContext | null>,
): Express {
  const app = express();
  const logger = createLogger();
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(['http://localhost:5173']));

  // Mirrors Phase 3 static-route-before-/:id mount for manual intake.
  app.post('/api/jobs/manual', async (req, res) => {
    const parsed = manualJobRequestSchema
      .extend({ canonicalUrl: z.string().trim().max(2048).nullable().optional() })
      .parse(req.body);
    const { job, created } = await ingestManualJob(pool, parsed, getScoringContext);
    res.status(created ? 201 : 200).json(job);
  });

  app.use(
    '/api/jobs',
    createJobsRouter({
      pool,
      ...(getScoringContext ? { getScoringContext } : {}),
    }),
  );
  app.use(createErrorHandler(logger));
  return app;
}

describe('jobs module integration', () => {
  let pool: pg.Pool;

  beforeAll(() => {
    pool = createTestPool();
  });

  beforeEach(async () => {
    await resetTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('upserts by (source, external_id) and canonical_url without overwriting jd_text or application state', async () => {
    const first = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      upstreamSource: 'greenhouse',
      externalId: 'slug-backend-1',
      canonicalUrl: 'https://www.Example.com/jobs/1/?utm_source=feed',
      applyUrl: 'https://freehire.me/api/v1/go/slug-backend-1',
      title: 'Backend Engineer',
      company: 'Acme Corp',
      location: 'Bengaluru',
      jdText: 'Original frozen JD text.',
      postedAt: '2026-12-20T10:00:00.000Z',
    });
    expect(first.created).toBe(true);

    // Move application to saved and add notes so we verify upsert never touches it.
    await pool.query(
      `UPDATE applications SET status = 'saved', notes = 'Keep me' WHERE job_id = $1`,
      [first.jobId],
    );
    await pool.query(`UPDATE jobs SET last_seen_at = '2026-12-01T00:00:00Z' WHERE id = $1`, [
      first.jobId,
    ]);

    const byExternal = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      upstreamSource: 'greenhouse',
      externalId: 'slug-backend-1',
      canonicalUrl: 'https://example.com/jobs/1',
      applyUrl: 'https://freehire.me/api/v1/go/slug-backend-1?v=2',
      title: 'Changed Title Ignored',
      company: 'Changed Company Ignored',
      jdText: 'Overwritten JD must be ignored.',
      postedAt: '2026-12-21T10:00:00.000Z',
    });
    expect(byExternal).toEqual({ jobId: first.jobId, created: false });

    const byCanonical = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      upstreamSource: 'lever',
      externalId: 'different-slug',
      canonicalUrl: 'HTTPS://example.com/jobs/1/#apply',
      applyUrl: 'https://freehire.me/api/v1/go/slug-backend-1?v=3',
      title: 'Another Title Ignored',
      company: 'Acme Corp',
      jdText: 'Another overwritten JD ignored.',
    });
    expect(byCanonical).toEqual({ jobId: first.jobId, created: false });

    const jobRow = await pool.query<{
      title: string;
      jd_text: string;
      apply_url: string;
      posted_at: Date;
      last_seen_at: Date;
    }>(`SELECT title, jd_text, apply_url, posted_at, last_seen_at FROM jobs WHERE id = $1`, [
      first.jobId,
    ]);
    expect(jobRow.rows[0]?.title).toBe('Backend Engineer');
    expect(jobRow.rows[0]?.jd_text).toBe('Original frozen JD text.');
    expect(jobRow.rows[0]?.apply_url).toBe('https://freehire.me/api/v1/go/slug-backend-1?v=3');
    expect(jobRow.rows[0]?.posted_at.toISOString()).toBe('2026-12-21T10:00:00.000Z');
    expect(jobRow.rows[0]?.last_seen_at.getTime()).toBeGreaterThan(
      new Date('2026-12-10T00:00:00Z').getTime(),
    );

    const appRow = await pool.query<{ status: string; notes: string }>(
      `SELECT status, notes FROM applications WHERE job_id = $1`,
      [first.jobId],
    );
    expect(appRow.rows[0]).toEqual({ status: 'saved', notes: 'Keep me' });

    const events = await pool.query<{ event_type: string }>(
      `SELECT event_type FROM application_events WHERE job_id = $1`,
      [first.jobId],
    );
    expect(events.rows).toEqual([{ event_type: 'created' }]);
  });

  it('handles concurrent upserts on both unique indexes without 23505 errors', async () => {
    const externalResults = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        upsertDiscoveredJob(pool, {
          source: 'freehire',
          externalId: 'race-slug-1',
          canonicalUrl: null,
          title: `Role ${index}`,
          company: 'Race Corp',
          jdText: `JD ${index}`,
        }),
      ),
    );
    const createdExternal = externalResults.filter((r) => r.created);
    expect(createdExternal).toHaveLength(1);
    expect(new Set(externalResults.map((r) => r.jobId)).size).toBe(1);

    const urlResults = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        upsertDiscoveredJob(pool, {
          source: 'freehire',
          externalId: `race-url-slug-${index}`,
          canonicalUrl: 'https://www.race.example/jobs/99/?utm_source=x',
          title: `URL Role ${index}`,
          company: 'Race Corp',
          jdText: `URL JD ${index}`,
        }),
      ),
    );
    const createdUrl = urlResults.filter((r) => r.created);
    expect(createdUrl).toHaveLength(1);
    expect(new Set(urlResults.map((r) => r.jobId)).size).toBe(1);

    const countResult = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM jobs`,
    );
    expect(countResult.rows[0]?.total).toBe(2);
  });

  it('allows multiple jobs with NULL canonical_url', async () => {
    const first = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'slug-null-url-1',
      canonicalUrl: null,
      title: 'Role One',
      company: 'Alpha',
      jdText: 'First JD',
    });
    const second = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'slug-null-url-2',
      canonicalUrl: '',
      title: 'Role Two',
      company: 'Beta',
      jdText: 'Second JD',
    });
    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(first.jobId).not.toBe(second.jobId);
  });

  it('bypasses exclusions on manual JD intake, returns 201 then 200 on duplicate, and validates URL scheme', async () => {
    expect(isTitleExcluded('Software Engineer Intern', ['intern'])).toBe(true);
    expect(isTitleExcluded('Internal Tools Engineer', ['intern'])).toBe(false);

    const app = createTestApp(pool);
    const req = createTestRequest(app);

    const createdRes = await req.post('/api/jobs/manual').send({
      title: 'Software Engineer Intern',
      company: 'Manual Corp',
      location: 'Remote',
      jdText: 'Pasted JD text.',
      canonicalUrl: 'HTTPS://WWW.Manual.example/Jobs/1/?utm_campaign=fall#desc',
    });
    expect(createdRes.status).toBe(201);
    const createdJob = jobDetailSchema.parse(createdRes.body);
    expect(createdJob.source).toBe('manual');
    expect(createdJob.canonicalUrl).toBe('https://manual.example/Jobs/1');
    expect(createdJob.jdText).toBe('Pasted JD text.');

    const dupRes = await req.post('/api/jobs/manual').send({
      title: 'Updated Ignored',
      company: 'Manual Corp',
      jdText: 'Should not overwrite.',
      canonicalUrl: 'https://manual.example/Jobs/1/',
    });
    expect(dupRes.status).toBe(200);
    const dupJob = jobDetailSchema.parse(dupRes.body);
    expect(dupJob.id).toBe(createdJob.id);
    expect(dupJob.jdText).toBe('Pasted JD text.');

    const emptyUrlRes = await req.post('/api/jobs/manual').send({
      title: 'No URL Role',
      company: 'Manual Corp',
      jdText: 'Role without URL.',
      canonicalUrl: '',
    });
    expect(emptyUrlRes.status).toBe(201);
    expect(jobDetailSchema.parse(emptyUrlRes.body).canonicalUrl).toBeNull();

    const badSchemeRes = await req.post('/api/jobs/manual').send({
      title: 'Unsafe URL Role',
      company: 'Manual Corp',
      jdText: 'Role with javascript URL.',
      canonicalUrl: 'javascript:alert(1)',
    });
    expect(badSchemeRes.status).toBe(400);
    expect(badSchemeRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lists jobs without jdText, filters/sorts/escapes LIKE wildcards, and computes isStale', async () => {
    const context: ScoringContext = {
      resumeSetHash: 'hash-current',
      modelId: 'gpt-test',
      promptVersion: PROMPT_VERSION,
    };

    const jobA = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'job-a',
      canonicalUrl: 'https://example.com/a',
      title: '100% Backend Engineer',
      company: 'Alpha Systems',
      location: 'Bengaluru',
      jdText: 'SECRET_SHOULD_NOT_APPEAR_IN_LIST_A',
      postedAt: '2026-12-25T10:00:00.000Z',
    });
    const jobB = await upsertDiscoveredJob(pool, {
      source: 'manual',
      canonicalUrl: 'https://example.com/b',
      title: 'Platform Engineer',
      company: 'Beta Labs',
      location: 'Remote',
      jdText: 'SECRET_SHOULD_NOT_APPEAR_IN_LIST_B',
      postedAt: '2026-12-26T10:00:00.000Z',
    });
    const jobC = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'job-c',
      canonicalUrl: null,
      title: 'Unscored Role',
      company: 'Gamma Tech',
      location: 'Pune',
      jdText: 'SECRET_SHOULD_NOT_APPEAR_IN_LIST_C',
      postedAt: '2026-12-24T10:00:00.000Z',
    });

    // Older score on jobA (stale), then newer score matching current context.
    await recordJobScore(pool, {
      jobId: jobA.jobId,
      resumeSetHash: 'hash-old',
      modelId: 'gpt-test',
      promptVersion: PROMPT_VERSION,
      score: 40,
      rubricLabel: 'Weak',
      recommendedResumeId: null,
      recommendedResumeLabel: null,
      reasoning: 'Old score',
      minYearsExp: 6,
      riskNotes: [],
      inputTokens: 100,
      outputTokens: 50,
      latencyMs: 200,
    });
    await recordJobScore(pool, {
      jobId: jobA.jobId,
      resumeSetHash: 'hash-current',
      modelId: 'gpt-test',
      promptVersion: PROMPT_VERSION,
      score: 88,
      rubricLabel: 'Strong',
      recommendedResumeId: null,
      recommendedResumeLabel: 'Backend Resume',
      reasoning: 'Latest score',
      minYearsExp: 3,
      riskNotes: ['Night shift overlap'],
      inputTokens: 120,
      outputTokens: 60,
      latencyMs: 210,
    });

    // Stale score on jobB with unknown years (minYearsExp = null).
    await recordJobScore(pool, {
      jobId: jobB.jobId,
      resumeSetHash: 'hash-other',
      modelId: 'gpt-test',
      promptVersion: PROMPT_VERSION,
      score: 62,
      rubricLabel: 'Moderate',
      recommendedResumeId: null,
      recommendedResumeLabel: null,
      reasoning: 'Needs re-score',
      minYearsExp: null,
      riskNotes: [],
      inputTokens: 100,
      outputTokens: 40,
      latencyMs: 180,
    });

    // Move jobC out of matches into saved to verify view filter.
    await pool.query(`UPDATE applications SET status = 'saved' WHERE job_id = $1`, [jobC.jobId]);

    const app = createTestApp(pool, async () => context);
    const req = createTestRequest(app);

    const defaultListRes = await req.get('/api/jobs?view=matches');
    expect(defaultListRes.status).toBe(200);
    const defaultList = jobListResponseSchema.parse(defaultListRes.body);
    expect(defaultList.total).toBe(2);
    expect(defaultList.items.map((item) => item.id)).toEqual([jobB.jobId, jobA.jobId]);
    for (const rawItem of defaultListRes.body.items as Array<Record<string, unknown>>) {
      expect('jdText' in rawItem).toBe(false);
    }
    expect(defaultList.items[0]?.isStale).toBe(true);
    expect(defaultList.items[1]?.isStale).toBe(false);
    expect(defaultList.items[1]?.latestScore?.score).toBe(88);

    const scoreSortRes = await req.get('/api/jobs?view=matches&sort=score');
    expect(scoreSortRes.status).toBe(200);
    expect(jobListResponseSchema.parse(scoreSortRes.body).items.map((i) => i.id)).toEqual([
      jobA.jobId,
      jobB.jobId,
    ]);

    const minScoreRes = await req.get('/api/jobs?view=matches&minScore=75');
    expect(jobListResponseSchema.parse(minScoreRes.body).items.map((i) => i.id)).toEqual([
      jobA.jobId,
    ]);

    const knownYearsRes = await req.get(
      '/api/jobs?view=matches&maxYearsExp=4&includeUnknownYears=false',
    );
    expect(jobListResponseSchema.parse(knownYearsRes.body).items.map((i) => i.id)).toEqual([
      jobA.jobId,
    ]);

    const includeUnknownRes = await req.get(
      '/api/jobs?view=matches&maxYearsExp=4&includeUnknownYears=true',
    );
    expect(jobListResponseSchema.parse(includeUnknownRes.body).items.map((i) => i.id)).toEqual([
      jobB.jobId,
      jobA.jobId,
    ]);

    const defaultUnknownRes = await req.get('/api/jobs?view=matches&maxYearsExp=4');
    expect(jobListResponseSchema.parse(defaultUnknownRes.body).items.map((i) => i.id)).toEqual([
      jobB.jobId,
      jobA.jobId,
    ]);

    const wildcardRes = await req.get('/api/jobs?view=matches&q=100%25');
    expect(jobListResponseSchema.parse(wildcardRes.body).items.map((i) => i.id)).toEqual([
      jobA.jobId,
    ]);

    const sourceRes = await req.get('/api/jobs?view=matches&source=manual');
    expect(jobListResponseSchema.parse(sourceRes.body).items.map((i) => i.id)).toEqual([
      jobB.jobId,
    ]);

    const savedRes = await req.get('/api/jobs?view=saved');
    expect(jobListResponseSchema.parse(savedRes.body).items.map((i) => i.id)).toEqual([jobC.jobId]);

    const detailRes = await req.get(`/api/jobs/${jobA.jobId}`);
    expect(detailRes.status).toBe(200);
    const detail = jobDetailSchema.parse(detailRes.body);
    expect(detail.jdText).toBe('SECRET_SHOULD_NOT_APPEAR_IN_LIST_A');
    expect(detail.scores).toHaveLength(2);
    expect(detail.scores[0]?.score).toBe(88);
    expect(detail.events).toHaveLength(1);

    const missingRes = await req.get('/api/jobs/00000000-0000-0000-0000-000000000000');
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const badUuidRes = await req.get('/api/jobs/not-a-uuid');
    expect(badUuidRes.status).toBe(400);
    expect(badUuidRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('supports scoring queue helpers while protecting already-scored rows from failure downgrade', async () => {
    const older = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'score-older',
      title: 'Older Job',
      company: 'Alpha',
      jdText: 'Older JD',
      postedAt: '2026-12-20T00:00:00.000Z',
    });
    const newer = await upsertDiscoveredJob(pool, {
      source: 'freehire',
      externalId: 'score-newer',
      title: 'Newer Job',
      company: 'Beta',
      jdText: 'Newer JD',
      postedAt: '2026-12-27T00:00:00.000Z',
    });

    expect(await countJobsByScoringStatus(pool, ['pending'])).toBe(2);
    const queue = await listJobsForScoring(pool, ['pending'], 10);
    expect(queue.map((j) => j.id)).toEqual([newer.jobId, older.jobId]);

    await setJobsScoringError(pool, [older.jobId], 'paused_circuit_open');
    const paused = await getJobForScoring(pool, older.jobId);
    expect(paused?.scoringStatus).toBe('pending');
    expect(paused?.scoringError).toBe('paused_circuit_open');

    await recordJobScore(pool, {
      jobId: newer.jobId,
      resumeSetHash: 'h1',
      modelId: 'm1',
      promptVersion: PROMPT_VERSION,
      score: 79,
      rubricLabel: 'Strong',
      recommendedResumeId: null,
      recommendedResumeLabel: null,
      reasoning: 'Good fit',
      minYearsExp: 2,
      riskNotes: [],
      inputTokens: 50,
      outputTokens: 25,
      latencyMs: 100,
    });

    await markJobScoringFailed(pool, newer.jobId, 'transient failure');
    const stillScored = await getJobForScoring(pool, newer.jobId);
    expect(stillScored?.scoringStatus).toBe('scored');
    expect(stillScored?.scoringError).toBeNull();

    await markJobScoringFailed(pool, older.jobId, 'bad llm output');
    const failed = await getJobForScoring(pool, older.jobId);
    expect(failed?.scoringStatus).toBe('failed');
    expect(failed?.scoringError).toBe('bad llm output');
  });
});
