import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { REPO_ROOT, assertTestDatabaseUrl, removeDataDir, resetE2eState } from './reset-state.js';

const API_TSX_BIN = path.join(REPO_ROOT, 'apps/api/node_modules/.bin/tsx');
const MIGRATE_SCRIPT = path.join(REPO_ROOT, 'apps/api/src/cli/migrate.ts');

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

  await resetE2eState();

  return async () => {
    await removeDataDir();
  };
}
