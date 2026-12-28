import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAppRuntime } from '../../src/app.js';
import {
  createLogger,
  ensureStorageDirs,
  loadConfig,
  type AppConfig,
} from '../../src/core/index.js';
import { computeResumeSetHash as matchingComputeResumeSetHash } from '../../src/modules/matching/index.js';
import {
  computeResumeSetHash as resumesComputeResumeSetHash,
  getActiveResumes,
} from '../../src/modules/resumes/index.js';
import { createTestPool, getTestDatabaseUrl, resetTestDatabase } from '../helpers/db.js';
import { DEFAULT_TEST_ORIGIN, createTestRequest } from '../helpers/request.js';
import { startStubServer, type StubServer } from '../helpers/stub-server.js';

const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

function buildSyntheticPdf(lines: readonly string[]): Buffer {
  const contentLines = ['BT', '/F1 11 Tf', '50 750 Td', '14 TL'];
  for (const line of lines) {
    const escaped = line.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
    contentLines.push(`(${escaped}) Tj T*`);
  }
  contentLines.push('ET');
  const stream = contentLines.join('\n');

  const objects = [
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Page /Parent 4 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 1 0 R >> >> /Contents 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Catalog /Pages 4 0 R >>',
  ];

  let out = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(out, 'utf8'));
    out += `${i + 1} 0 obj\n${objects[i] ?? ''}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(out, 'utf8');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

function makeUniqueResumePdf(tag: string): Buffer {
  return buildSyntheticPdf([
    `Resume Variant ${tag}`,
    `Email: owner-${tag}@example.com Phone: +91 98765 43210`,
    'Experience: Built backend APIs in TypeScript, Node.js, Express 5, and PostgreSQL 17.',
    'Designed reliable ingestion pipelines, deduplication upserts, and automated test suites.',
    'Maintained production observability, structured logging, and secure file-handling routes.',
  ]);
}

function buildConfig(dataDir: string, overrides: Partial<Record<string, string>> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: getTestDatabaseUrl(),
    DATA_DIR: dataDir,
    APP_ORIGINS: DEFAULT_TEST_ORIGIN,
    LLM_CONCURRENCY: '2',
    ...overrides,
  });
}

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const first = cookies[0];
  if (!first) {
    throw new Error('Expected Set-Cookie header from auth response');
  }
  return first.split(';')[0] ?? first;
}

async function setupOwnerSession(app: ReturnType<typeof createAppRuntime>['app']): Promise<string> {
  const req = createTestRequest(app);
  const setupRes = await req.post('/api/auth/setup').send({
    email: 'owner@example.com',
    password: 'correct-horse-battery-staple',
  });
  expect(setupRes.status).toBe(201);
  return extractSessionCookie(setupRes.headers['set-cookie']);
}

async function pollUntilTerminalRun(
  app: ReturnType<typeof createAppRuntime>['app'],
  cookie: string,
  runId: string,
): Promise<{ trigger: string; status: string }> {
  const req = createTestRequest(app);
  for (let i = 0; i < 40; i += 1) {
    const res = await req.get(`/api/ingest/runs/${runId}`).set('Cookie', cookie);
    expect(res.status).toBe(200);
    if (res.body.status !== 'running') {
      return res.body as { trigger: string; status: string };
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Ingest run ${runId} did not reach a terminal status`);
}

describe('app wiring integration', () => {
  const pool: pg.Pool = createTestPool();
  const tempDirs: string[] = [];
  let llmFixtureText = '';
  let stub: StubServer | undefined;
  let activeRuntime: ReturnType<typeof createAppRuntime> | undefined;

  async function createRuntime(overrides: Partial<Record<string, string>> = {}) {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shortlist-app-test-'));
    tempDirs.push(dataDir);
    await ensureStorageDirs(dataDir);
    const config = buildConfig(dataDir, overrides);
    const runtime = createAppRuntime({
      config,
      pool,
      logger: createLogger(config.secrets),
    });
    activeRuntime = runtime;
    return runtime;
  }

  beforeAll(async () => {
    llmFixtureText = await fs.readFile(path.join(FIXTURES_DIR, 'llm-score.json'), 'utf8');
  });

  beforeEach(async () => {
    await resetTestDatabase(pool);
  });

  afterEach(async () => {
    if (activeRuntime) {
      await activeRuntime.waitForShutdown();
      activeRuntime = undefined;
    }
    if (stub) {
      await stub.close();
      stub = undefined;
    }
    await resetTestDatabase(pool);
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await fs.rm(dir, { recursive: true, force: true });
      }
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  it('rejects unauthenticated requests across all protected routers while returning 404 for unknown /api paths', async () => {
    const { app } = await createRuntime();
    const req = createTestRequest(app);
    const sampleId = '11111111-1111-4111-8111-111111111111';

    const checks = [
      req.get('/api/auth/me'),
      req.get('/api/resumes'),
      req.get('/api/preferences'),
      req.get('/api/jobs'),
      req.post('/api/jobs/manual').send({}),
      req.patch(`/api/applications/${sampleId}`).send({ status: 'saved' }),
      req.get('/api/views/summary'),
      req.get('/api/ingest/runs'),
      req.post(`/api/jobs/${sampleId}/rescore`),
    ];

    const responses = await Promise.all(checks);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }

    const unknown = await req.get('/api/does-not-exist');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });

  it('handles manual job normalization, scheme validation, inline scoring, duplicate dedupe, and active-run deferral', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixtureText);
    });

    const { app } = await createRuntime({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'stub-secret-key',
      LLM_MODEL: 'stub-model',
    });
    const cookie = await setupOwnerSession(app);
    const req = createTestRequest(app);

    const resumeRes = await req
      .post('/api/resumes')
      .set('Cookie', cookie)
      .field('label', 'Backend Resume')
      .attach('file', makeUniqueResumePdf('manual-inline'), 'backend.pdf');
    expect(resumeRes.status).toBe(201);
    const resumeId = resumeRes.body.id as string;

    const invalidScheme = await req.post('/api/jobs/manual').set('Cookie', cookie).send({
      title: 'Backend Engineer',
      company: 'Acme Corp',
      jdText: 'TypeScript and PostgreSQL role.',
      canonicalUrl: 'ftp://evil.example/jobs/1',
    });
    expect(invalidScheme.status).toBe(400);
    expect(invalidScheme.body.error.code).toBe('VALIDATION_ERROR');

    const emptyUrlRes = await req.post('/api/jobs/manual').set('Cookie', cookie).send({
      title: 'Platform Engineer',
      company: 'Acme Corp',
      jdText: 'Build platform APIs with Express 5 and PostgreSQL 17.',
      canonicalUrl: '',
    });
    expect(emptyUrlRes.status).toBe(201);
    expect(emptyUrlRes.body.canonicalUrl).toBeNull();
    expect(emptyUrlRes.body.scoringStatus).toBe('scored');
    expect(emptyUrlRes.body.latestScore.score).toBe(82);
    expect(emptyUrlRes.body.latestScore.recommendedResumeId).toBe(resumeId);
    expect(stub.requests).toHaveLength(1);

    const firstWithUrl = await req.post('/api/jobs/manual').set('Cookie', cookie).send({
      title: 'API Engineer',
      company: 'Beta Labs',
      jdText: 'Own TypeScript backend services.',
      canonicalUrl: 'https://www.example.com/jobs/api-1/?utm_source=board',
    });
    expect(firstWithUrl.status).toBe(201);
    expect(firstWithUrl.body.canonicalUrl).toBe('https://example.com/jobs/api-1');
    expect(firstWithUrl.body.scoringStatus).toBe('scored');
    expect(stub.requests).toHaveLength(2);

    const duplicate = await req.post('/api/jobs/manual').set('Cookie', cookie).send({
      title: 'API Engineer',
      company: 'Beta Labs',
      jdText: 'Updated duplicate text should be ignored.',
      canonicalUrl: 'https://example.com/jobs/api-1',
    });
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.id).toBe(firstWithUrl.body.id);
    expect(stub.requests).toHaveLength(2);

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

    const whileRunning = await req.post('/api/jobs/manual').set('Cookie', cookie).send({
      title: 'Systems Engineer',
      company: 'Gamma Inc',
      jdText: 'Distributed systems with PostgreSQL.',
      canonicalUrl: '',
    });
    expect(whileRunning.status).toBe(201);
    expect(whileRunning.body.scoringStatus).toBe('pending');
    expect(whileRunning.body.latestScore).toBeNull();
    expect(stub.requests).toHaveLength(2);
  });

  it('routes static ingest retry-failed ahead of /runs/:id', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixtureText);
    });

    const runtime = await createRuntime({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'stub-secret-key',
      LLM_MODEL: 'stub-model',
    });
    const cookie = await setupOwnerSession(runtime.app);
    const req = createTestRequest(runtime.app);

    const retryRes = await req.post('/api/ingest/runs/retry-failed').set('Cookie', cookie);
    expect(retryRes.status).toBe(202);
    expect(typeof retryRes.body.runId).toBe('string');

    await runtime.waitForShutdown();
    const run = await pollUntilTerminalRun(runtime.app, cookie, retryRes.body.runId as string);
    expect(run.trigger).toBe('retry_failed');
    expect(run.status).toBe('completed');
  });

  it('keeps resume set hashes aligned across resumes and matching and flips isStale when a resume changes', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(llmFixtureText);
    });

    const { app } = await createRuntime({
      LLM_BASE_URL: stub.baseUrl,
      LLM_API_KEY: 'stub-secret-key',
      LLM_MODEL: 'stub-model',
    });
    const cookie = await setupOwnerSession(app);
    const req = createTestRequest(app);

    const resumeRes = await req
      .post('/api/resumes')
      .set('Cookie', cookie)
      .field('label', 'Primary Resume')
      .attach('file', makeUniqueResumePdf('hash-v1'), 'resume-v1.pdf');
    expect(resumeRes.status).toBe(201);
    const resumeId = resumeRes.body.id as string;

    const activeResumes = await getActiveResumes(pool);
    expect(resumesComputeResumeSetHash(activeResumes)).toBe(
      matchingComputeResumeSetHash(activeResumes),
    );

    const createdJob = await req.post('/api/jobs/manual').set('Cookie', cookie).send({
      title: 'Fullstack Engineer',
      company: 'Delta Co',
      jdText: 'TypeScript, React, Express, and PostgreSQL.',
      canonicalUrl: 'https://example.com/jobs/delta-1',
    });
    expect(createdJob.status).toBe(201);
    expect(createdJob.body.isStale).toBe(false);
    const jobId = createdJob.body.id as string;

    const initialList = await req.get('/api/jobs?view=matches').set('Cookie', cookie);
    expect(initialList.status).toBe(200);
    expect(initialList.body.items[0].isStale).toBe(false);

    // Replacing the resume PDF changes its sha256 and flips existing scores stale.
    const replaceRes = await req
      .put(`/api/resumes/${resumeId}`)
      .set('Cookie', cookie)
      .field('label', 'Primary Resume v2')
      .attach('file', makeUniqueResumePdf('hash-v2'), 'resume-v2.pdf');
    expect(replaceRes.status).toBe(200);

    const staleList = await req.get('/api/jobs?view=matches').set('Cookie', cookie);
    expect(staleList.status).toBe(200);
    expect(staleList.body.items[0].isStale).toBe(true);

    const staleDetail = await req.get(`/api/jobs/${jobId}`).set('Cookie', cookie);
    expect(staleDetail.status).toBe(200);
    expect(staleDetail.body.isStale).toBe(true);

    const rescoreRes = await req.post(`/api/jobs/${jobId}/rescore`).set('Cookie', cookie);
    expect(rescoreRes.status).toBe(200);

    const freshDetail = await req.get(`/api/jobs/${jobId}`).set('Cookie', cookie);
    expect(freshDetail.status).toBe(200);
    expect(freshDetail.body.isStale).toBe(false);
    expect(freshDetail.body.scores).toHaveLength(2);
  });
});
