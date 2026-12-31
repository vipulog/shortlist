import { manualJobRequestSchema } from '@shortlist/contracts';
import express, { type Express } from 'express';
import type pg from 'pg';
import type { AppConfig, Logger, SessionValidator } from './core/index.js';
import {
  checkDataDirWritable,
  checkDatabaseReady,
  createCsrfGuard,
  createErrorHandler,
  createRequestIdMiddleware,
  createRequireAuth,
  sendError,
} from './core/index.js';
import { createApplicationsRouter, createViewsRouter } from './modules/applications/index.js';
import { createAuthRouter, createAuthService } from './modules/auth/index.js';
import { createIngestionRouter, createIngestionService } from './modules/ingestion/index.js';
import {
  countJobsByScoringStatus,
  createJobsRouter,
  getJobById,
  getJobForScoring,
  ingestManualJob,
  isTitleExcluded,
  listJobsForScoring,
  markJobScoringFailed,
  recordJobScore,
  setJobsScoringError,
  upsertDiscoveredJob,
} from './modules/jobs/index.js';
import { createMatchingRouter, createMatchingService } from './modules/matching/index.js';
import { createPreferencesRouter, getPreferences } from './modules/preferences/index.js';
import {
  computeResumeSetHash,
  createResumesRouter,
  createResumesService,
  getActiveResumes,
} from './modules/resumes/index.js';

export type AppDeps = {
  ownerWeb?: { html: string; assetsDir: string };
  config: AppConfig;
  pool: pg.Pool;
  logger: Logger;
  validateSession?: SessionValidator;
  checkDbReady?: () => Promise<boolean>;
  checkStorageReady?: () => Promise<boolean>;
  shutdownSignal?: AbortSignal;
};

export type AppRuntime = {
  app: Express;
  waitForShutdown: () => Promise<void>;
};

function normalizeManualJobBody(body: unknown): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return body;
  }
  const record = body as Record<string, unknown>;
  const rawUrl = record['canonicalUrl'];
  if (rawUrl === null || (typeof rawUrl === 'string' && rawUrl.trim() === '')) {
    const rest = { ...record };
    delete rest['canonicalUrl'];
    return rest;
  }
  return body;
}

export function createAppRuntime(deps: AppDeps): AppRuntime {
  const app = express();
  const isDbReady = deps.checkDbReady ?? (() => checkDatabaseReady(deps.pool));
  const isStorageReady =
    deps.checkStorageReady ?? (() => checkDataDirWritable(deps.config.dataDir));

  const authService = createAuthService({ pool: deps.pool, config: deps.config });
  const requireAuth = createRequireAuth(deps.validateSession ?? authService.validateSession);
  const resumesService = createResumesService({
    pool: deps.pool,
    config: deps.config,
    logger: deps.logger,
  });
  const matchingService = createMatchingService({
    pool: deps.pool,
    config: deps.config,
    logger: deps.logger,
    getActiveResumes,
    getJobForScoring,
    recordJobScore,
    markJobScoringFailed,
    setJobsScoringError,
    computeResumeSetHash,
  });
  const ingestionService = createIngestionService({
    pool: deps.pool,
    config: deps.config,
    logger: deps.logger,
    getPreferences,
    upsertDiscoveredJob,
    listJobsForScoring,
    countJobsByScoringStatus,
    scoreBatch: matchingService.scoreBatch,
    isTitleExcluded,
    ...(deps.shutdownSignal ? { shutdownSignal: deps.shutdownSignal } : {}),
  });

  app.disable('x-powered-by');
  app.use(createRequestIdMiddleware());
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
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

  // Public auth routes (/status, /setup, /login); router self-protects /logout and /me.
  app.use(
    '/api/auth',
    createAuthRouter(authService, {
      cookieSecure: deps.config.cookieSecure,
      ...(deps.validateSession ? { validateSession: deps.validateSession } : {}),
    }),
  );
  app.use('/api/resumes', requireAuth, createResumesRouter(resumesService));
  app.use(
    '/api/preferences',
    requireAuth,
    createPreferencesRouter(
      deps.pool,
      {
        maxFetchedPerRun: deps.config.maxFetchedPerRun,
        maxJobsScoredPerRun: deps.config.maxJobsScoredPerRun,
        maxPagesPerPhrase: deps.config.maxPagesPerPhrase,
      },
      {
        maxResumes: deps.config.maxResumes,
        maxResumeBytes: deps.config.maxResumeBytes,
        maxResumePages: deps.config.maxResumePages,
        maxResumeChars: deps.config.maxResumeChars,
      },
    ),
  );

  // Static POST /api/jobs/manual must be registered before /api/jobs/:id.
  app.post('/api/jobs/manual', requireAuth, async (req, res) => {
    const parsed = manualJobRequestSchema.parse(normalizeManualJobBody(req.body));
    const { job, created } = await ingestManualJob(
      deps.pool,
      parsed,
      matchingService.getScoringContext,
    );
    let responseJob = job;
    if (created || job.scoringStatus === 'pending') {
      await matchingService.scoreJobIfIdle(job.id);
      responseJob = (await getJobById(deps.pool, job.id, matchingService.getScoringContext)) ?? job;
    }
    res.status(created ? 201 : 200).json(responseJob);
  });

  // Mount both jobs and matching routers under /api/jobs behind a single requireAuth check
  // while keeping unknown /api/* routes returning 404 instead of 401.
  app.use(
    '/api/jobs',
    requireAuth,
    createJobsRouter({
      pool: deps.pool,
      getScoringContext: matchingService.getScoringContext,
    }),
    createMatchingRouter(matchingService),
  );
  app.use('/api/applications', requireAuth, createApplicationsRouter({ pool: deps.pool }));
  app.use(
    '/api/views',
    requireAuth,
    createViewsRouter({ pool: deps.pool, ownerTz: deps.config.ownerTz }),
  );
  app.use('/api/ingest', requireAuth, createIngestionRouter(ingestionService));

  if (deps.ownerWeb) {
    const { html, assetsDir } = deps.ownerWeb;
    app.use(
      '/assets',
      express.static(assetsDir, { immutable: true, maxAge: '1y', index: false, redirect: false }),
    );
    // Reserve both namespaces even when no API route or asset matched.
    app.get(/^\/(?!api(?:\/|$)|assets(?:\/|$))[^.]*$/i, (req, res, next) => {
      if (!req.accepts('html')) {
        next();
        return;
      }
      res
        .set({
          'Cache-Control': 'no-cache',
          'Content-Security-Policy':
            "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        })
        .send(html);
    });
  }

  app.use((_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'Route not found');
  });

  app.use(createErrorHandler(deps.logger));

  return {
    app,
    waitForShutdown: () => ingestionService.waitForAll(),
  };
}

export function createApp(deps: AppDeps): Express {
  return createAppRuntime(deps).app;
}
