import pg from 'pg';

export function assertTestDatabaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl || rawUrl.trim() === '') {
    throw new Error(
      'TEST_DATABASE_URL is required for integration tests. Export it in your shell (or source .env); .env is not loaded automatically.',
    );
  }
  const parsed = new URL(rawUrl);
  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run destructive test operation against non-_test database: ${dbName}`,
    );
  }
  return rawUrl;
}

export function getTestDatabaseUrl(): string {
  return assertTestDatabaseUrl(process.env['TEST_DATABASE_URL']);
}

export function createTestPool(): pg.Pool {
  return new pg.Pool({ connectionString: getTestDatabaseUrl() });
}

export async function resetTestDatabase(pool: pg.Pool): Promise<void> {
  assertTestDatabaseUrl(process.env['TEST_DATABASE_URL']);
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
}
