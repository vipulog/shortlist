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

function buildPreferencesTestApp(): Express {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: getTestDatabaseUrl(),
    DATA_DIR: '/tmp/shortlist-core-prefs-test',
    APP_ORIGINS: DEFAULT_TEST_ORIGIN,
  });
  const logger = createLogger(config.secrets);
  const app = express();
  app.use(createRequestIdMiddleware());
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(config.appOrigins));
  app.use('/api/preferences', createPreferencesRouter(pool));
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
    });
    expect(typeof res.body.updatedAt).toBe('string');

    const stored = await getPreferences(pool);
    expect(stored.country).toBe('in');
  });

  it('persists updates and deduplicates freehireSourceTypes', async () => {
    const app = buildPreferencesTestApp();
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
