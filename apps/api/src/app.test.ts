import type pg from 'pg';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { SESSION_COOKIE_NAME, createLogger, loadConfig } from './core/index.js';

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

  it('honors injected validateSession on /api/auth/me and /api/auth/logout', async () => {
    const queries: string[] = [];
    const stubPool = {
      query: async (sql: string) => {
        queries.push(sql);
        return { rows: [], rowCount: 0 };
      },
    } as unknown as pg.Pool;

    const app = createApp({
      config: createTestConfig(),
      pool: stubPool,
      logger: createLogger(),
      validateSession: async (token) =>
        token === 'valid-injected-token' ? { userId: 1, email: 'injected@example.com' } : null,
    });

    const deniedMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${SESSION_COOKIE_NAME}=invalid-token`);
    expect(deniedMe.status).toBe(401);
    expect(deniedMe.body.error.code).toBe('UNAUTHORIZED');

    const deniedLogout = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${SESSION_COOKIE_NAME}=invalid-token`);
    expect(deniedLogout.status).toBe(401);
    expect(deniedLogout.body.error.code).toBe('UNAUTHORIZED');
    expect(queries).toHaveLength(0);

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `${SESSION_COOKIE_NAME}=valid-injected-token`);
    expect(meRes.status).toBe(200);
    expect(meRes.body).toEqual({
      userId: 1,
      email: 'injected@example.com',
      llmConfigured: false,
      ownerTz: 'Asia/Kolkata',
    });
    expect(queries).toHaveLength(0);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${SESSION_COOKIE_NAME}=valid-injected-token`);
    expect(logoutRes.status).toBe(204);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('DELETE FROM sessions');
  });

  it('honors injected validateSession on /api/auth/status without querying sessions', async () => {
    const queries: string[] = [];
    const stubPool = {
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FROM sessions')) {
          throw new Error('Unexpected sessions table query');
        }
        return { rows: [{ exists: true }], rowCount: 1 };
      },
    } as unknown as pg.Pool;

    const app = createApp({
      config: createTestConfig(),
      pool: stubPool,
      logger: createLogger(),
      validateSession: async (token) =>
        token === 'valid-injected-token' ? { userId: 1, email: 'injected@example.com' } : null,
    });

    const validStatus = await request(app)
      .get('/api/auth/status')
      .set('Cookie', `${SESSION_COOKIE_NAME}=valid-injected-token`);
    expect(validStatus.status).toBe(200);
    expect(validStatus.body).toEqual({ setupComplete: true, authenticated: true });

    const invalidStatus = await request(app)
      .get('/api/auth/status')
      .set('Cookie', `${SESSION_COOKIE_NAME}=invalid-token`);
    expect(invalidStatus.status).toBe(200);
    expect(invalidStatus.body).toEqual({ setupComplete: true, authenticated: false });

    expect(queries).toHaveLength(2);
    expect(queries.every((sql) => !sql.includes('sessions'))).toBe(true);
  });

  it('requires auth for POST /api/jobs/:id/rescore while keeping unknown /api routes 404', async () => {
    const app = createApp({
      config: createTestConfig(),
      pool: dummyPool,
      logger: createLogger(),
      validateSession: async () => null,
    });

    const sampleId = '11111111-1111-4111-8111-111111111111';
    const noCookie = await request(app)
      .post(`/api/jobs/${sampleId}/rescore`)
      .set('Origin', 'http://localhost:5173');
    expect(noCookie.status).toBe(401);
    expect(noCookie.body.error.code).toBe('UNAUTHORIZED');

    const badCookie = await request(app)
      .post(`/api/jobs/${sampleId}/rescore`)
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${SESSION_COOKIE_NAME}=bad-token`);
    expect(badCookie.status).toBe(401);
    expect(badCookie.body.error.code).toBe('UNAUTHORIZED');

    const unknown = await request(app).get('/api/does-not-exist');
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });
});
