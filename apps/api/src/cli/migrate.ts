import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import { loadMigrationConfig } from '../core/index.js';

export type MigrateOptions = {
  direction?: 'up' | 'down';
  useTestDb?: boolean;
};

export async function runMigrations(options: MigrateOptions = {}): Promise<void> {
  const direction = options.direction ?? 'up';
  const useTestDb = options.useTestDb ?? false;
  const { databaseUrl, migrationsDir } = loadMigrationConfig(useTestDb);

  await runner({
    databaseUrl,
    dir: migrationsDir,
    direction,
    migrationsTable: 'pgmigrations',
    checkOrder: true,
    log: (msg) => {
      process.stdout.write(`${msg}\n`);
    },
  });
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const args = new Set(process.argv.slice(2));
  const direction = args.has('down') ? 'down' : 'up';
  const useTestDb = args.has('--test');

  void runMigrations({ direction, useTestDb }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Migration failed: ${message}\n`);
    process.exitCode = 1;
  });
}
