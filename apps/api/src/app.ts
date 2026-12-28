import express, { type Express } from 'express';
import type pg from 'pg';
import type { AppConfig, Logger, SessionValidator } from './core/index.js';
import {
  checkDataDirWritable,
  checkDatabaseReady,
  createCsrfGuard,
  createErrorHandler,
  createRequestIdMiddleware,
  sendError,
} from './core/index.js';

export type AppDeps = {
  config: AppConfig;
  pool: pg.Pool;
  logger: Logger;
  validateSession?: SessionValidator;
  checkDbReady?: () => Promise<boolean>;
  checkStorageReady?: () => Promise<boolean>;
};

export function createApp(deps: AppDeps): Express {
  const app = express();
  const isDbReady = deps.checkDbReady ?? (() => checkDatabaseReady(deps.pool));
  const isStorageReady =
    deps.checkStorageReady ?? (() => checkDataDirWritable(deps.config.dataDir));

  app.disable('x-powered-by');
  app.use(createRequestIdMiddleware());
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(deps.config.appOrigins));

  app.get('/api/healthz', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/readyz', async (_req, res) => {
    const [dbReady, storageReady] = await Promise.all([isDbReady(), isStorageReady()]);
    const ready = dbReady && storageReady;
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      checks: {
        database: dbReady ? 'ok' : 'unavailable',
        storage: storageReady ? 'ok' : 'unavailable',
      },
    });
  });

  // Feature routers and protected routes are mounted in Phase 3 integration.

  app.use((_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'Route not found');
  });

  app.use(createErrorHandler(deps.logger));

  return app;
}
