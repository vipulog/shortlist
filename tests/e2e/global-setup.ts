import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(E2E_DIR, '../..');
const DATA_DIR = '/tmp/shortlist-e2e-data';
const API_PACKAGE_JSON = path.join(REPO_ROOT, 'apps/api/package.json');
const API_TSX_BIN = path.join(REPO_ROOT, 'apps/api/node_modules/.bin/tsx');
const MIGRATE_SCRIPT = path.join(REPO_ROOT, 'apps/api/src/cli/migrate.ts');

type PgPoolLike = {
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
};

type PgModuleLike = {
  Pool: new (options: { connectionString: string }) => PgPoolLike;
};

function assertTestDatabaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl || rawUrl.trim() === '') {
    throw new Error('TEST_DATABASE_URL is required to run E2E tests.');
  }
  const dbName = new URL(rawUrl).pathname.replace(/^\/+/, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run E2E tests against non-_test database: ${dbName}`);
  }
  return rawUrl;
}

async function resetDataDir(): Promise<void> {
  const resumesDir = path.join(DATA_DIR, 'resumes');
  const tmpDir = path.join(DATA_DIR, 'tmp');
  await fs.rm(resumesDir, { recursive: true, force: true });
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.mkdir(resumesDir, { recursive: true, mode: 0o700 });
  await fs.mkdir(tmpDir, { recursive: true, mode: 0o700 });
}

async function truncateDatabase(databaseUrl: string): Promise<void> {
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

export default async function globalSetup(): Promise<() => Promise<void>> {
  const testDatabaseUrl = assertTestDatabaseUrl(process.env['TEST_DATABASE_URL']);

  execFileSync(API_TSX_BIN, [MIGRATE_SCRIPT, '--test'], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      TEST_DATABASE_URL: testDatabaseUrl,
      MIGRATIONS_DIR: './apps/api/migrations',
    },
    stdio: 'inherit',
  });

  await truncateDatabase(testDatabaseUrl);
  await resetDataDir();

  const controlReset = await fetch('http://127.0.0.1:4199/__control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reset: true }),
  });
  if (!controlReset.ok) {
    throw new Error(`Failed to reset E2E stub server: HTTP ${controlReset.status}`);
  }

  return async () => {
    await fs.rm(DATA_DIR, { recursive: true, force: true });
  };
}
