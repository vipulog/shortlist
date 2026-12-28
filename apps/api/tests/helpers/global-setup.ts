import { runMigrations } from '../../src/cli/migrate.js';
import { assertTestDatabaseUrl } from './db.js';

export default async function globalSetup(): Promise<void> {
  assertTestDatabaseUrl(process.env['TEST_DATABASE_URL']);
  await runMigrations({ direction: 'up', useTestDb: true });
}
