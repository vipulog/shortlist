import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(E2E_DIR, '../..');
export const E2E_DATA_DIR = '/tmp/shortlist-e2e-data';
export const STUB_CONTROL_URL = 'http://127.0.0.1:4199/__control';

const API_PACKAGE_JSON = path.join(REPO_ROOT, 'apps/api/package.json');

type PgPoolLike = {
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
};

type PgModuleLike = {
  Pool: new (options: { connectionString: string }) => PgPoolLike;
};

export function assertTestDatabaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl || rawUrl.trim() === '') {
    throw new Error('TEST_DATABASE_URL is required to run E2E tests.');
  }
  const dbName = new URL(rawUrl).pathname.replace(/^\/+/, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run E2E tests against non-_test database: ${dbName}`);
  }
  return rawUrl;
}

export async function resetDataDir(): Promise<void> {
  const resumesDir = path.join(E2E_DATA_DIR, 'resumes');
  const tmpDir = path.join(E2E_DATA_DIR, 'tmp');
  await fs.rm(resumesDir, { recursive: true, force: true });
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.mkdir(E2E_DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.mkdir(resumesDir, { recursive: true, mode: 0o700 });
  await fs.mkdir(tmpDir, { recursive: true, mode: 0o700 });
}

export async function removeDataDir(): Promise<void> {
  await fs.rm(E2E_DATA_DIR, { recursive: true, force: true });
}

export async function truncateTestDatabase(databaseUrl: string): Promise<void> {
  const requireFromApi = createRequire(API_PACKAGE_JSON);
  const pg = requireFromApi('pg') as PgModuleLike;
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await pool.query(`
      TRUNCATE TABLE
        application_events,
        applications,
        job_scores,
        jobs,
        ingest_runs,
        resumes,
        preferences,
        sessions,
        users
      RESTART IDENTITY CASCADE
    `);
  } finally {
    await pool.end();
  }
}

export async function resetStubServer(): Promise<void> {
  const response = await fetch(STUB_CONTROL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reset: true }),
  });
  if (!response.ok) {
    throw new Error(`Failed to reset E2E stub server: HTTP ${response.status}`);
  }
}

export async function resetE2eState(): Promise<string> {
  const testDatabaseUrl = assertTestDatabaseUrl(process.env['TEST_DATABASE_URL']);
  await truncateTestDatabase(testDatabaseUrl);
  await resetDataDir();
  await resetStubServer();
  return testDatabaseUrl;
}
