import type pg from 'pg';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { createLogger, loadConfig } from './core/index.js';

function createTestConfig() {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://shortlist:shortlist@127.0.0.1:5432/shortlist_test',
    DATA_DIR: '/tmp/shortlist-unit-test',
    APP_ORIGINS: 'http://localhost:5173',
  });
}

const dummyPool = {} as pg.Pool;

describe('createApp shell', () => {
  it('returns 200 on /api/healthz', async () => {
    const app = createApp({
      config: createTestConfig(),
      pool: dummyPool,
      logger: createLogger(),
    });

    const res = await request(app).get('/api/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 200 when db and storage are ready and 503 otherwise', async () => {
    const readyApp = createApp({
      config: createTestConfig(),
      pool: dummyPool,
      logger: createLogger(),
      checkDbReady: async () => true,
      checkStorageReady: async () => true,
    });
    const okRes = await request(readyApp).get('/api/readyz');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ok');

    const degradedApp = createApp({
      config: createTestConfig(),
      pool: dummyPool,
      logger: createLogger(),
      checkDbReady: async () => false,
      checkStorageReady: async () => true,
    });
    const failRes = await request(degradedApp).get('/api/readyz');
    expect(failRes.status).toBe(503);
    expect(failRes.body.checks.database).toBe('unavailable');
    expect(failRes.body.checks.storage).toBe('ok');
  });

  it('returns JSON 404 envelope for unknown routes and rejects disallowed origins', async () => {
    const app = createApp({
      config: createTestConfig(),
      pool: dummyPool,
      logger: createLogger(),
    });

    const notFound = await request(app).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('NOT_FOUND');

    const csrf = await request(app)
      .post('/api/does-not-exist')
      .set('Origin', 'https://untrusted.example')
      .send({});
    expect(csrf.status).toBe(403);
    expect(csrf.body.error.code).toBe('FORBIDDEN');
  });
});
