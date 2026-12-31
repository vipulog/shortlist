import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(E2E_DIR, '../..');
const E2E_DATA_DIR = '/tmp/shortlist-e2e-data';
const API_PORT = process.env['E2E_API_PORT']?.trim() || process.env['API_PORT']?.trim() || '3100';
const STUB_ORIGIN = 'http://127.0.0.1:4199';
const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;
const WEB_ORIGIN = 'http://127.0.0.1:4173';

function requireTestDatabaseUrl(): string {
  const rawUrl = process.env['TEST_DATABASE_URL'];
  if (!rawUrl || rawUrl.trim() === '') {
    throw new Error(
      'TEST_DATABASE_URL is required and must point to a database ending in _test. Export it in your shell (or source .env); .env is not loaded automatically.',
    );
  }
  const dbName = new URL(rawUrl).pathname.replace(/^\/+/, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run E2E tests against non-_test database: ${dbName}`);
  }
  return rawUrl;
}

function requireBuildArtifacts(): void {
  const missing = ['apps/api/dist/server.js', 'apps/web/dist/index.html'].filter(
    (relativePath) => !existsSync(path.join(REPO_ROOT, relativePath)),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing build output (${missing.join(', ')}). Run pnpm build before pnpm test:e2e.`,
    );
  }
}

const testDatabaseUrl = requireTestDatabaseUrl();
requireBuildArtifacts();

export default defineConfig({
  testDir: E2E_DIR,
  testMatch: '**/*.spec.ts',
  testIgnore: 'demo.spec.ts',
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['html', { open: 'never' }], ['list']],
  globalSetup: path.join(E2E_DIR, 'global-setup.ts'),
  use: {
    baseURL: WEB_ORIGIN,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: './apps/api/node_modules/.bin/tsx tests/e2e/stub-server.ts',
      cwd: REPO_ROOT,
      url: `${STUB_ORIGIN}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'node apps/api/dist/server.js',
      cwd: REPO_ROOT,
      url: `${API_ORIGIN}/api/healthz`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        NODE_ENV: 'test',
        DATABASE_URL: testDatabaseUrl,
        TEST_DATABASE_URL: testDatabaseUrl,
        MAX_RESUME_PAGES: '7',
        DATA_DIR: E2E_DATA_DIR,
        MIGRATIONS_DIR: './apps/api/migrations',
        HOST: '127.0.0.1',
        PORT: API_PORT,
        OWNER_TZ: 'Asia/Kolkata',
        COOKIE_SECURE: 'false',
        APP_ORIGINS: 'http://localhost:4173,http://127.0.0.1:4173',
        LLM_BASE_URL: `${STUB_ORIGIN}/v1`,
        LLM_API_KEY: 'stub-key',
        LLM_MODEL: 'stub-model',
        FREEHIRE_BASE_URL: `${STUB_ORIGIN}/api/v1`,
        FREEHIRE_HEALTH_URL: `${STUB_ORIGIN}/health`,
      },
    },
    {
      command: '../../node_modules/.bin/vite preview --host 127.0.0.1 --port 4173 --strictPort',
      cwd: path.join(REPO_ROOT, 'apps/web'),
      url: WEB_ORIGIN,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        API_PORT,
      },
    },
  ],
});
