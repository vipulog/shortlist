import http from 'node:http';
import { createApp } from './app.js';
import { createLogger, createPool, ensureStorageDirs, loadConfig } from './core/index.js';

async function sweepStuckIngestRuns(pool: ReturnType<typeof createPool>): Promise<number> {
  const result = await pool.query(
    `UPDATE ingest_runs
     SET status = 'failed',
         finished_at = now(),
         errors_json = errors_json || $1::jsonb
     WHERE status = 'running'`,
    [JSON.stringify(['interrupted_by_restart'])],
  );
  return result.rowCount ?? 0;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.secrets);
  const pool = createPool(config.databaseUrl);
  const shutdownController = new AbortController();

  await ensureStorageDirs(config.dataDir);

  try {
    const swept = await sweepStuckIngestRuns(pool);
    if (swept > 0) {
      logger.warn('Marked interrupted ingest runs as failed on boot', { count: swept });
    }
  } catch (error) {
    logger.warn('Skipped ingest run boot sweep', { error });
  }

  const app = createApp({ config, pool, logger });
  const server = http.createServer(app);

  let closing = false;
  async function shutdown(signal: string): Promise<void> {
    if (closing) {
      return;
    }
    closing = true;
    logger.info('Shutting down server', { signal });
    shutdownController.abort();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await pool.end();
    logger.info('Server stopped cleanly');
  }

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  server.listen(config.port, config.host, () => {
    logger.info('Shortlist API listening', {
      host: config.host,
      port: config.port,
      llmConfigured: config.llmConfigured,
    });
  });
}

void main();
