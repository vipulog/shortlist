import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express, { type Express } from 'express';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createCsrfGuard,
  createErrorHandler,
  createLogger,
  createRequestIdMiddleware,
  ensureStorageDirs,
  getStoragePaths,
  loadConfig,
  sendError,
} from '../../src/core/index.js';
import {
  computeResumeSetHash,
  createResumesRouter,
  createResumesService,
  getActiveResumes,
} from '../../src/modules/resumes/index.js';
import { createTestPool, getTestDatabaseUrl, resetTestDatabase } from '../helpers/db.js';
import { DEFAULT_TEST_ORIGIN, createTestRequest } from '../helpers/request.js';

const pool = createTestPool();
const FIXTURES_DIR = path.resolve(import.meta.dirname, '../fixtures');
const tempDirs: string[] = [];

function buildSyntheticPdf(linesPerPage: readonly (readonly string[])[]): Buffer {
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds: number[] = [];
  for (const lines of linesPerPage) {
    const contentLines = ['BT', '/F1 11 Tf', '50 750 Td', '14 TL'];
    for (const line of lines) {
      const escaped = line.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
      contentLines.push(`(${escaped}) Tj T*`);
    }
    contentLines.push('ET');
    const stream = contentLines.join('\n');
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`,
    );
    const pageId = addObj(
      `<< /Type /Page /Parent PAGES_REF /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }
  const pagesId = addObj(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
  );
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  for (let i = 0; i < objects.length; i += 1) {
    objects[i] = (objects[i] ?? '').replaceAll('PAGES_REF', `${pagesId} 0 R`);
  }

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
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

function makeUniqueValidPdf(tag: string): Buffer {
  return buildSyntheticPdf([
    [
      `Resume Variant ${tag}`,
      `Email: user-${tag}@example.com Phone: +91 98765 43210`,
      `GitHub: github.com/user-${tag} LinkedIn: linkedin.com/in/user-${tag}`,
      'Experience: Engineered backend services in TypeScript, Node.js, Go, and PostgreSQL 17.',
      'Delivered reliable job discovery workflows, database migrations, and automated test suites.',
      'Maintained production observability, error redaction, and secure file-handling pipelines.',
    ],
  ]);
}

async function createTempDataDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shortlist-resumes-test-'));
  tempDirs.push(dir);
  await ensureStorageDirs(dir);
  return dir;
}

async function seedOwner(): Promise<void> {
  await pool.query(
    `INSERT INTO users (id, email, password_hash)
     VALUES (1, 'owner@example.com', 'not-used-here')`,
  );
  await pool.query(`INSERT INTO preferences (id) VALUES (1)`);
}

function buildResumesTestApp(
  dataDir: string,
  overrides: {
    maxResumeBytes?: number;
    maxResumePages?: number;
    maxResumeChars?: number;
    maxResumes?: number;
  } = {},
): Express {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: getTestDatabaseUrl(),
    DATA_DIR: dataDir,
    APP_ORIGINS: DEFAULT_TEST_ORIGIN,
    ...(overrides.maxResumeBytes ? { MAX_RESUME_BYTES: String(overrides.maxResumeBytes) } : {}),
    MAX_RESUME_PAGES: overrides.maxResumePages?.toString(),
    ...(overrides.maxResumeChars ? { MAX_RESUME_CHARS: String(overrides.maxResumeChars) } : {}),
    ...(overrides.maxResumes ? { MAX_RESUMES: String(overrides.maxResumes) } : {}),
  });
  const logger = createLogger(config.secrets);
  const service = createResumesService({ pool, config, logger });

  const app = express();
  app.use(createRequestIdMiddleware());
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(config.appOrigins));
  app.use('/api/resumes', createResumesRouter(service));
  app.use((_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'Route not found');
  });
  app.use(createErrorHandler(logger));
  return app;
}

beforeEach(async () => {
  await resetTestDatabase(pool);
  await seedOwner();
});

afterEach(async () => {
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

describe('resumes integration', () => {
  it('uploads a valid PDF with redacted preview, mode 0600, and safe download headers', async () => {
    const dataDir = await createTempDataDir();
    const app = buildResumesTestApp(dataDir, { maxResumeChars: 350 });
    const req = createTestRequest(app);
    const validPdf = await fs.readFile(path.join(FIXTURES_DIR, 'sample-valid.pdf'));

    const created = await req
      .post('/api/resumes')
      .field('label', 'Backend Resume')
      .attach('file', validPdf, 'backend-cv.pdf');
    expect(created.status).toBe(201);
    expect(created.body.label).toBe('Backend Resume');
    expect(created.body.extractedText).toContain('candidate@example.com');
    expect(created.body.scrubbedText).not.toContain('candidate@example.com');
    expect(created.body.scrubbedText).not.toContain('98765 43210');
    expect(created.body.scrubbedText).not.toContain('github.com/sample-user');
    expect(created.body.scrubbedText.length).toBeLessThanOrEqual(350);

    const { resumesDir } = getStoragePaths(dataDir);
    const files = await fs.readdir(resumesDir);
    expect(files).toHaveLength(1);
    const storedStat = await fs.stat(path.join(resumesDir, files[0] ?? ''));
    expect(storedStat.mode & 0o777).toBe(0o600);

    const download = await req.get(`/api/resumes/${created.body.id}/file`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['content-disposition']).toContain('attachment;');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.headers['content-security-policy']).toBe('sandbox');

    const active = await getActiveResumes(pool);
    expect(active).toHaveLength(1);
    const hash = computeResumeSetHash(active);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(
      computeResumeSetHash([
        { id: '22222222-2222-2222-2222-222222222222', sha256: 'b'.repeat(64) },
        { id: '11111111-1111-1111-1111-111111111111', sha256: 'a'.repeat(64) },
      ]),
    ).toBe(
      computeResumeSetHash([
        { id: '11111111-1111-1111-1111-111111111111', sha256: 'a'.repeat(64) },
        { id: '22222222-2222-2222-2222-222222222222', sha256: 'b'.repeat(64) },
      ]),
    );
  });

  it('accepts the configured page limit and rejects a longer replacement', async () => {
    const dataDir = await createTempDataDir();
    const req = createTestRequest(buildResumesTestApp(dataDir, { maxResumePages: 1 }));
    const created = await req
      .post('/api/resumes')
      .field('label', 'CV')
      .attach('file', makeUniqueValidPdf('single'), 'single.pdf');
    expect(created.status).toBe(201);

    const page = Array<string>(6).fill('Built and maintained backend services.');
    const replacement = await req
      .put(`/api/resumes/${created.body.id}`)
      .field('label', 'CV')
      .attach('file', buildSyntheticPdf([page, page]), 'double.pdf');
    expect(replacement.status).toBe(422);
    expect(replacement.body.error.message).toContain('1-page limit');
  });

  it('rejects non-PDF, oversized, empty/scanned (<200 chars), and >10-page PDFs', async () => {
    const dataDir = await createTempDataDir();
    const app = buildResumesTestApp(dataDir);
    const req = createTestRequest(app);

    const nonPdf = await req
      .post('/api/resumes')
      .field('label', 'Fake PDF')
      .attach('file', Buffer.from('not a pdf'), 'fake.pdf');
    expect(nonPdf.status).toBe(400);
    expect(nonPdf.body.error.code).toBe('VALIDATION_ERROR');

    const emptyPdf = await fs.readFile(path.join(FIXTURES_DIR, 'sample-empty.pdf'));
    const poorAts = await req
      .post('/api/resumes')
      .field('label', 'Scanned CV')
      .attach('file', emptyPdf, 'scan.pdf');
    expect(poorAts.status).toBe(422);
    expect(poorAts.body.error.code).toBe('UNPROCESSABLE_ENTITY');
    expect(poorAts.body.error.message).toMatch(/ATS/i);

    const elevenPagePdf = buildSyntheticPdf(
      Array.from({ length: 11 }, (_, idx) => [`Page ${idx + 1} content line`]),
    );
    const tooManyPages = await req
      .post('/api/resumes')
      .field('label', 'Long CV')
      .attach('file', elevenPagePdf, 'long.pdf');
    expect(tooManyPages.status).toBe(422);
    expect(tooManyPages.body.error.code).toBe('UNPROCESSABLE_ENTITY');

    const smallLimitApp = buildResumesTestApp(dataDir, { maxResumeBytes: 1024 });
    const oversized = await createTestRequest(smallLimitApp)
      .post('/api/resumes')
      .field('label', 'Huge CV')
      .attach('file', Buffer.alloc(2048, 65), 'huge.pdf');
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('VALIDATION_ERROR');

    const corruptPdf = await req
      .post('/api/resumes')
      .field('label', 'Corrupt PDF')
      .attach('file', Buffer.from('%PDF-1.4\nnot-actually-valid-xref'), 'corrupt.pdf');
    expect(corruptPdf.status).toBe(422);
    expect(corruptPdf.body.error.code).toBe('UNPROCESSABLE_ENTITY');

    // Valid header/xref/catalog that opens via getDocumentProxy and getMeta, then fails in extractText.
    const postOpenCorruptPdf = (() => {
      const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [99 0 R] /Count 1 >>',
      ];
      let out = '%PDF-1.4\n';
      const offsets = [0];
      for (let i = 0; i < objects.length; i += 1) {
        offsets.push(Buffer.byteLength(out, 'binary'));
        out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
      }
      const xrefPos = Buffer.byteLength(out, 'binary');
      out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
      for (let i = 1; i <= objects.length; i += 1) {
        out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
      }
      out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
      return Buffer.from(out, 'binary');
    })();
    const postOpenCorrupt = await req
      .post('/api/resumes')
      .field('label', 'Post-open Corrupt PDF')
      .attach('file', postOpenCorruptPdf, 'post-open-corrupt.pdf');
    expect(postOpenCorrupt.status).toBe(422);
    expect(postOpenCorrupt.body.error.code).toBe('UNPROCESSABLE_ENTITY');

    const { resumesDir, tmpDir } = getStoragePaths(dataDir);
    expect(await fs.readdir(resumesDir)).toHaveLength(0);
    expect(await fs.readdir(tmpDir)).toHaveLength(0);
  });

  it('enforces 5-resume cap (409 on 6th) and unlinks rolled-back duplicate uploads', async () => {
    const dataDir = await createTempDataDir();
    const app = buildResumesTestApp(dataDir);
    const req = createTestRequest(app);

    for (let i = 1; i <= 5; i += 1) {
      const res = await req
        .post('/api/resumes')
        .field('label', `Resume ${i}`)
        .attach('file', makeUniqueValidPdf(`v${i}`), `r${i}.pdf`);
      expect(res.status).toBe(201);
    }

    const sixth = await req
      .post('/api/resumes')
      .field('label', 'Resume 6')
      .attach('file', makeUniqueValidPdf('v6'), 'r6.pdf');
    expect(sixth.status).toBe(409);
    expect(sixth.body.error.code).toBe('CONFLICT');

    // Concurrent duplicate sha256 test on a fresh database and storage directory.
    const dupDataDir = await createTempDataDir();
    const dupApp = buildResumesTestApp(dupDataDir);
    const dupReq = createTestRequest(dupApp);
    await resetTestDatabase(pool);
    await seedOwner();
    const sharedPdf = makeUniqueValidPdf('dup');
    const [first, second] = await Promise.all([
      dupReq.post('/api/resumes').field('label', 'Dup A').attach('file', sharedPdf, 'dup-a.pdf'),
      dupReq.post('/api/resumes').field('label', 'Dup B').attach('file', sharedPdf, 'dup-b.pdf'),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);

    const { resumesDir, tmpDir } = getStoragePaths(dupDataDir);
    const dbCount = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM resumes',
    );
    expect(dbCount.rows[0]?.count).toBe('1');
    expect(await fs.readdir(resumesDir)).toHaveLength(1);
    expect(await fs.readdir(tmpDir)).toHaveLength(0);
  });

  it('supports label-only PUT, dup-sha256 check on other row, self-replace clearing live FKs while keeping labels, and DELETE cleanup', async () => {
    const dataDir = await createTempDataDir();
    const app = buildResumesTestApp(dataDir);
    const req = createTestRequest(app);

    const pdfA = makeUniqueValidPdf('alpha');
    const pdfB = makeUniqueValidPdf('beta');
    const pdfC = makeUniqueValidPdf('gamma');

    const resA = await req
      .post('/api/resumes')
      .field('label', 'Alpha')
      .attach('file', pdfA, 'a.pdf');
    const resB = await req
      .post('/api/resumes')
      .field('label', 'Beta')
      .attach('file', pdfB, 'b.pdf');
    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);

    const hashBeforeLabelEdit = computeResumeSetHash(await getActiveResumes(pool));

    const labelOnly = await req
      .put(`/api/resumes/${resA.body.id}`)
      .send({ label: 'Alpha Renamed' });
    expect(labelOnly.status).toBe(200);
    expect(labelOnly.body.id).toBe(resA.body.id);
    expect(labelOnly.body.label).toBe('Alpha Renamed');
    expect(computeResumeSetHash(await getActiveResumes(pool))).toBe(hashBeforeLabelEdit);

    // Duplicate sha256 against another row returns 409.
    const dupOther = await req
      .put(`/api/resumes/${resB.body.id}`)
      .field('label', 'Beta Collision')
      .attach('file', pdfA, 'collision.pdf');
    expect(dupOther.status).toBe(409);
    expect(dupOther.body.error.code).toBe('CONFLICT');

    // Seed a job, score, and application referencing resA.
    const jobRes = await pool.query<{ id: string }>(
      `INSERT INTO jobs (source, title, company, jd_text)
       VALUES ('manual', 'Backend Engineer', 'Acme', 'Build APIs')
       RETURNING id`,
    );
    const jobId = jobRes.rows[0]?.id ?? '';
    await pool.query(
      `INSERT INTO job_scores (
         job_id, resume_set_hash, model_id, prompt_version, score, rubric_label,
         recommended_resume_id, recommended_resume_label, reasoning
       ) VALUES ($1, 'h1', 'm1', 'v1', 82, 'Strong', $2, 'Alpha Renamed', 'Good fit')`,
      [jobId, resA.body.id],
    );
    await pool.query(
      `INSERT INTO applications (job_id, status, chosen_resume_id, chosen_resume_label)
       VALUES ($1, 'applied', $2, 'Alpha Renamed')`,
      [jobId, resA.body.id],
    );

    // Self-replace with same bytes succeeds (excludes own id).
    const selfReplace = await req
      .put(`/api/resumes/${resA.body.id}`)
      .field('label', 'Alpha Same Bytes')
      .attach('file', pdfA, 'a-same.pdf');
    expect(selfReplace.status).toBe(200);
    expect(selfReplace.body.id).toBe(resA.body.id);

    // Replace with new file clears live FKs while keeping label snapshots.
    const replaced = await req
      .put(`/api/resumes/${resA.body.id}`)
      .field('label', 'Alpha v2')
      .attach('file', pdfC, 'a-v2.pdf');
    expect(replaced.status).toBe(200);

    const scoreAfterReplace = await pool.query<{
      recommended_resume_id: string | null;
      recommended_resume_label: string | null;
    }>('SELECT recommended_resume_id, recommended_resume_label FROM job_scores WHERE job_id = $1', [
      jobId,
    ]);
    expect(scoreAfterReplace.rows[0]).toEqual({
      recommended_resume_id: null,
      recommended_resume_label: 'Alpha Renamed',
    });

    const appAfterReplace = await pool.query<{
      chosen_resume_id: string | null;
      chosen_resume_label: string | null;
    }>('SELECT chosen_resume_id, chosen_resume_label FROM applications WHERE job_id = $1', [jobId]);
    expect(appAfterReplace.rows[0]).toEqual({
      chosen_resume_id: null,
      chosen_resume_label: 'Alpha Renamed',
    });

    // Seed a second job referencing resB, then hard-delete resB and verify snapshots persist.
    const jobBRes = await pool.query<{ id: string }>(
      `INSERT INTO jobs (source, title, company, jd_text)
       VALUES ('manual', 'Platform Engineer', 'BetaCorp', 'Operate clusters')
       RETURNING id`,
    );
    const jobBId = jobBRes.rows[0]?.id ?? '';
    await pool.query(
      `INSERT INTO job_scores (
         job_id, resume_set_hash, model_id, prompt_version, score, rubric_label,
         recommended_resume_id, recommended_resume_label, reasoning
       ) VALUES ($1, 'h2', 'm1', 'v1', 76, 'Strong', $2, 'Beta', 'Solid match')`,
      [jobBId, resB.body.id],
    );
    await pool.query(
      `INSERT INTO applications (job_id, status, chosen_resume_id, chosen_resume_label)
       VALUES ($1, 'saved', $2, 'Beta')`,
      [jobBId, resB.body.id],
    );

    // Hard-delete resB and verify file is unlinked while label snapshots survive via ON DELETE SET NULL.
    const { resumesDir } = getStoragePaths(dataDir);
    expect(await fs.readdir(resumesDir)).toHaveLength(2);
    const deleted = await req.delete(`/api/resumes/${resB.body.id}`);
    expect(deleted.status).toBe(204);
    expect(await fs.readdir(resumesDir)).toHaveLength(1);

    const scoreAfterDelete = await pool.query<{
      recommended_resume_id: string | null;
      recommended_resume_label: string | null;
    }>('SELECT recommended_resume_id, recommended_resume_label FROM job_scores WHERE job_id = $1', [
      jobBId,
    ]);
    expect(scoreAfterDelete.rows[0]).toEqual({
      recommended_resume_id: null,
      recommended_resume_label: 'Beta',
    });

    const appAfterDelete = await pool.query<{
      chosen_resume_id: string | null;
      chosen_resume_label: string | null;
    }>('SELECT chosen_resume_id, chosen_resume_label FROM applications WHERE job_id = $1', [
      jobBId,
    ]);
    expect(appAfterDelete.rows[0]).toEqual({
      chosen_resume_id: null,
      chosen_resume_label: 'Beta',
    });
  });

  it('rejects POST, PUT, and DELETE with 409 while an ingest run is running', async () => {
    const dataDir = await createTempDataDir();
    const app = buildResumesTestApp(dataDir);
    const req = createTestRequest(app);

    const created = await req
      .post('/api/resumes')
      .field('label', 'Initial')
      .attach('file', makeUniqueValidPdf('lock'), 'init.pdf');
    expect(created.status).toBe(201);

    await pool.query(
      `INSERT INTO ingest_runs (trigger, status, counts_json)
       VALUES ('manual', 'running', '{"fetched":0,"droppedExcluded":0,"deduped":0,"inserted":0,"scored":0,"failedScoring":0,"deferredBacklog":0}'::jsonb)`,
    );

    const postBlocked = await req
      .post('/api/resumes')
      .field('label', 'Blocked')
      .attach('file', makeUniqueValidPdf('blocked'), 'blocked.pdf');
    expect(postBlocked.status).toBe(409);

    const putBlocked = await req.put(`/api/resumes/${created.body.id}`).send({ label: 'Blocked' });
    expect(putBlocked.status).toBe(409);

    const deleteBlocked = await req.delete(`/api/resumes/${created.body.id}`);
    expect(deleteBlocked.status).toBe(409);
  });
});
