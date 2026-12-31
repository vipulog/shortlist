import express, { type Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createCsrfGuard,
  createErrorHandler,
  createLogger,
  createRequestIdMiddleware,
  loadConfig,
} from '../../src/core/index.js';
import { createPreferencesRouter, getPreferences } from '../../src/modules/preferences/index.js';
import { createTestPool, getTestDatabaseUrl, resetTestDatabase } from '../helpers/db.js';
import { DEFAULT_TEST_ORIGIN, createTestRequest } from '../helpers/request.js';

const pool = createTestPool();

function buildPreferencesTestApp(overrides: Partial<Record<string, string>> = {}): Express {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: getTestDatabaseUrl(),
    DATA_DIR: '/tmp/shortlist-core-prefs-test',
    APP_ORIGINS: DEFAULT_TEST_ORIGIN,
    ...overrides,
  });
  const logger = createLogger(config.secrets);
  const app = express();
  app.use(createRequestIdMiddleware());
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(config.appOrigins));
  app.use(
    '/api/preferences',
    createPreferencesRouter(
      pool,
      {
        maxFetchedPerRun: config.maxFetchedPerRun,
        maxJobsScoredPerRun: config.maxJobsScoredPerRun,
        maxPagesPerPhrase: config.maxPagesPerPhrase,
      },
      {
        maxResumes: config.maxResumes,
        maxResumeBytes: config.maxResumeBytes,
        maxResumePages: config.maxResumePages,
        maxResumeChars: config.maxResumeChars,
      },
    ),
  );
  app.use(createErrorHandler(logger));
  return app;
}

beforeEach(async () => {
  await resetTestDatabase(pool);
});

afterAll(async () => {
  await pool.end();
});

describe('preferences integration', () => {
  it('initializes and returns default preferences when row is missing', async () => {
    const app = buildPreferencesTestApp();
    const req = createTestRequest(app);

    const res = await req.get('/api/preferences');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      targetSearchPhrases: [],
      country: 'in',
      excludedTitleWords: [],
      freehireSourceTypes: ['ats', 'company'],
      freehireOpenWithinDays: 14,
      freehireCountriesOnly: false,
      runLimits: {
        maxFetchedPerRun: 500,
        maxJobsScoredPerRun: 50,
        maxPagesPerPhrase: 3,
      },
      resumeLimits: {
        maxResumes: 5,
        maxResumeBytes: 5_242_880,
        maxResumePages: 10,
        maxResumeChars: 6000,
      },
    });
    expect(typeof res.body.updatedAt).toBe('string');

    const stored = await getPreferences(pool);
    expect(stored.country).toBe('in');
  });

  it('persists updates and deduplicates freehireSourceTypes', async () => {
    const app = buildPreferencesTestApp({
      MAX_FETCHED_PER_RUN: '300',
      MAX_JOBS_SCORED_PER_RUN: '25',
      MAX_PAGES_PER_PHRASE: '2',
      MAX_RESUMES: '3',
      MAX_RESUME_BYTES: '2097152',
      MAX_RESUME_PAGES: '14',
      MAX_RESUME_CHARS: '8000',
    });
    const req = createTestRequest(app);

    const update = await req.put('/api/preferences').send({
      targetSearchPhrases: ['backend engineer', 'go developer'],
      country: 'us',
      excludedTitleWords: ['intern', 'principal'],
      freehireSourceTypes: ['ats', 'aggregator', 'ats'],
      freehireOpenWithinDays: 30,
      freehireCountriesOnly: true,
    });
    expect(update.status).toBe(200);
    expect(update.body).toMatchObject({
      targetSearchPhrases: ['backend engineer', 'go developer'],
      country: 'us',
      excludedTitleWords: ['intern', 'principal'],
      freehireSourceTypes: ['ats', 'aggregator'],
      freehireOpenWithinDays: 30,
      freehireCountriesOnly: true,
      runLimits: {
        maxFetchedPerRun: 300,
        maxJobsScoredPerRun: 25,
        maxPagesPerPhrase: 2,
      },
      resumeLimits: {
        maxResumes: 3,
        maxResumeBytes: 2_097_152,
        maxResumePages: 14,
        maxResumeChars: 8000,
      },
    });

    const reloaded = await req.get('/api/preferences');
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.freehireSourceTypes).toEqual(['ats', 'aggregator']);
    expect(reloaded.body.freehireCountriesOnly).toBe(true);
  });

  it('rejects invalid payloads with 400 VALIDATION_ERROR and fieldErrors', async () => {
    const app = buildPreferencesTestApp();
    const req = createTestRequest(app);

    const emptySources = await req.put('/api/preferences').send({
      targetSearchPhrases: [],
      country: 'in',
      excludedTitleWords: [],
      freehireSourceTypes: [],
      freehireOpenWithinDays: 14,
      freehireCountriesOnly: false,
    });
    expect(emptySources.status).toBe(400);
    expect(emptySources.body.error.code).toBe('VALIDATION_ERROR');
    expect(emptySources.body.error.fieldErrors.freehireSourceTypes).toBeTruthy();

    const badWindow = await req.put('/api/preferences').send({
      targetSearchPhrases: [],
      country: 'in',
      excludedTitleWords: [],
      freehireSourceTypes: ['ats'],
      freehireOpenWithinDays: 400,
      freehireCountriesOnly: false,
    });
    expect(badWindow.status).toBe(400);
    expect(badWindow.body.error.code).toBe('VALIDATION_ERROR');
    expect(badWindow.body.error.fieldErrors.freehireOpenWithinDays).toBeTruthy();
  });
});
