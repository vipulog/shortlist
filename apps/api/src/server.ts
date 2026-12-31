import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createAppRuntime } from './app.js';
import {
  createLogger,
  createPool,
  ensureStorageDirs,
  loadConfig,
  REPO_ROOT,
} from './core/index.js';
import { sweepInterruptedRuns } from './modules/ingestion/index.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.secrets);
  const webDir = path.join(REPO_ROOT, 'apps/web/dist');
  const ownerWeb =
    config.nodeEnv === 'production'
      ? {
          html: await readFile(path.join(webDir, 'index.html'), 'utf8'),
          assetsDir: path.join(webDir, 'assets'),
        }
      : undefined;
  const pool = createPool(config.databaseUrl);
  const shutdownController = new AbortController();

  await ensureStorageDirs(config.dataDir);

  try {
    const swept = await sweepInterruptedRuns(pool);
    if (swept > 0) {
      logger.warn('Marked interrupted ingest runs as failed on boot', { count: swept });
    }
  } catch (error) {
    logger.warn('Skipped ingest run boot sweep', { error });
  }

  const { app, waitForShutdown } = createAppRuntime({
    ...(ownerWeb ? { ownerWeb } : {}),
    config,
    pool,
    logger,
    shutdownSignal: shutdownController.signal,
  });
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
    await waitForShutdown();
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
