import express, { type Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  SESSION_COOKIE_NAME,
  createCsrfGuard,
  createErrorHandler,
  createLogger,
  createRequestIdMiddleware,
  createRequireAuth,
  loadConfig,
  parseCookieHeader,
  sendError,
} from '../../src/core/index.js';
import {
  createAuthRouter,
  createAuthService,
  hashSessionToken,
} from '../../src/modules/auth/index.js';
import { createTestPool, getTestDatabaseUrl, resetTestDatabase } from '../helpers/db.js';
import { DEFAULT_TEST_ORIGIN, createTestRequest } from '../helpers/request.js';

const pool = createTestPool();

function buildAuthTestApp(
  options: { llmConfigured?: boolean; cookieSecure?: boolean } = {},
): Express {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DATABASE_URL: getTestDatabaseUrl(),
    DATA_DIR: '/tmp/shortlist-core-auth-test',
    APP_ORIGINS: DEFAULT_TEST_ORIGIN,
    COOKIE_SECURE: options.cookieSecure ? 'true' : 'false',
  };
  if (options.llmConfigured) {
    env['LLM_BASE_URL'] = 'http://127.0.0.1:65530/v1';
    env['LLM_API_KEY'] = 'test-key-secret';
    env['LLM_MODEL'] = 'test-model';
  }
  const config = loadConfig(env);
  const logger = createLogger(config.secrets);
  const authService = createAuthService({ pool, config });
  const requireAuth = createRequireAuth(authService.validateSession);

  const app = express();
  app.use(createRequestIdMiddleware());
  app.use(express.json({ limit: '512kb' }));
  app.use(createCsrfGuard(config.appOrigins));
  app.use('/api/auth', createAuthRouter(authService, { cookieSecure: config.cookieSecure }));
  app.get('/api/protected-check', requireAuth, (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use((_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'Route not found');
  });
  app.use(createErrorHandler(logger));
  return app;
}

function extractSetCookie(setCookieHeader: string | string[] | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = list.find((entry) => entry.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!match) {
    throw new Error('Expected session cookie to be set');
  }
  return match;
}

function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0] ?? '';
}

beforeEach(async () => {
  await resetTestDatabase(pool);
});

afterAll(async () => {
  await pool.end();
});

describe('auth integration', () => {
  it('returns PII-free status before and after setup', async () => {
    const app = buildAuthTestApp();
    const req = createTestRequest(app);

    const before = await req.get('/api/auth/status');
    expect(before.status).toBe(200);
    expect(before.body).toEqual({ setupComplete: false, authenticated: false });

    const setup = await req
      .post('/api/auth/setup')
      .send({ email: 'Owner@Example.com', password: 'strong-password-123' });
    expect(setup.status).toBe(201);
    const cookie = cookiePair(extractSetCookie(setup.headers['set-cookie']));

    const anonAfter = await req.get('/api/auth/status');
    expect(anonAfter.status).toBe(200);
    expect(anonAfter.body).toEqual({ setupComplete: true, authenticated: false });
    expect(Object.keys(anonAfter.body).sort()).toEqual(['authenticated', 'setupComplete']);

    const authedAfter = await req.get('/api/auth/status').set('Cookie', cookie);
    expect(authedAfter.status).toBe(200);
    expect(authedAfter.body).toEqual({ setupComplete: true, authenticated: true });
  });

  it('creates owner and default preferences transactionally and returns 409 on concurrent setup', async () => {
    const app = buildAuthTestApp({ llmConfigured: true });
    const req = createTestRequest(app);

    const [first, second] = await Promise.all([
      req.post('/api/auth/setup').send({ email: 'a@example.com', password: 'password-one' }),
      req.post('/api/auth/setup').send({ email: 'b@example.com', password: 'password-two' }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);

    const conflict = first.status === 409 ? first : second;
    expect(conflict.body.error.code).toBe('CONFLICT');

    const winner = first.status === 201 ? first : second;
    expect(winner.body.llmConfigured).toBe(true);
    const setCookie = extractSetCookie(winner.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const usersCount = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM users',
    );
    const prefsCount = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM preferences',
    );
    expect(usersCount.rows[0]?.count).toBe('1');
    expect(prefsCount.rows[0]?.count).toBe('1');

    // Verify only the SHA-256 hash is stored in sessions, not the raw token.
    const rawToken = parseCookieHeader(cookiePair(setCookie))[SESSION_COOKIE_NAME] ?? '';
    const sessionRow = await pool.query<{ token_hash: string }>('SELECT token_hash FROM sessions');
    expect(sessionRow.rows[0]?.token_hash).toBe(hashSessionToken(rawToken));
    expect(sessionRow.rows[0]?.token_hash).not.toBe(rawToken);
  });

  it('validates login, exposes llmConfigured on /me, and revokes session on logout', async () => {
    const app = buildAuthTestApp({ llmConfigured: false });
    const req = createTestRequest(app);

    const setup = await req
      .post('/api/auth/setup')
      .send({ email: 'owner@example.com', password: 'correct-horse-battery' });
    expect(setup.status).toBe(201);
    const setupCookie = cookiePair(extractSetCookie(setup.headers['set-cookie']));

    const logout = await req.post('/api/auth/logout').set('Cookie', setupCookie);
    expect(logout.status).toBe(204);

    const meAfterLogout = await req.get('/api/auth/me').set('Cookie', setupCookie);
    expect(meAfterLogout.status).toBe(401);
    expect(meAfterLogout.body.error.code).toBe('UNAUTHORIZED');

    const wrongPw = await req
      .post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'wrong-password' });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('UNAUTHORIZED');

    const login = await req
      .post('/api/auth/login')
      .send({ email: 'OWNER@EXAMPLE.COM', password: 'correct-horse-battery' });
    expect(login.status).toBe(200);
    const loginCookie = cookiePair(extractSetCookie(login.headers['set-cookie']));

    const me = await req.get('/api/auth/me').set('Cookie', loginCookie);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      userId: 1,
      email: 'owner@example.com',
      llmConfigured: false,
      ownerTz: 'Asia/Kolkata',
    });
  });

  it('blocks unauthenticated access and rejects invalid CSRF origins while allowing headerless local calls', async () => {
    const app = buildAuthTestApp();
    const req = createTestRequest(app);

    const unauthedProtected = await req.get('/api/protected-check');
    expect(unauthedProtected.status).toBe(401);

    const nullOrigin = await req.raw
      .post('/api/auth/setup')
      .set('Origin', 'null')
      .send({ email: 'owner@example.com', password: 'password-123' });
    expect(nullOrigin.status).toBe(403);
    expect(nullOrigin.body.error.code).toBe('FORBIDDEN');

    const crossSite = await req.raw
      .post('/api/auth/setup')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ email: 'owner@example.com', password: 'password-123' });
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.error.code).toBe('FORBIDDEN');

    const headerless = await req.raw
      .post('/api/auth/setup')
      .send({ email: 'owner@example.com', password: 'password-123' });
    expect(headerless.status).toBe(201);
  });

  it('rate limits login and setup attempts after 10 requests in 15 minutes', async () => {
    const app = buildAuthTestApp();
    const req = createTestRequest(app);

    for (let i = 0; i < 10; i += 1) {
      const res = await req
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'bad' });
      expect(res.status).toBe(401);
    }

    const limited = await req
      .post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'bad' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('sets Secure cookie attribute when cookieSecure is true', async () => {
    const app = buildAuthTestApp({ cookieSecure: true });
    const req = createTestRequest(app);

    const res = await req
      .post('/api/auth/setup')
      .send({ email: 'owner@example.com', password: 'secure-password-123' });
    expect(res.status).toBe(201);
    expect(extractSetCookie(res.headers['set-cookie'])).toContain('Secure');
  });
});
