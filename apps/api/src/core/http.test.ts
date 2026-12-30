import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  createCsrfGuard,
  createErrorHandler,
  createRequireAuth,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
} from './http.js';
import { createLogger, redactSecrets } from './logger.js';

describe('core/http and core/logger', () => {
  it('parses cookie headers safely including URI-encoded values', () => {
    expect(parseCookieHeader(undefined)).toEqual({});
    expect(parseCookieHeader(`${SESSION_COOKIE_NAME}=abc%2B123; other=value`)).toEqual({
      [SESSION_COOKIE_NAME]: 'abc+123',
      other: 'value',
    });
  });

  it('enforces CSRF origin and Sec-Fetch-Site rules on mutations', async () => {
    const app = express();
    app.use(createCsrfGuard(['http://localhost:5173']));
    app.post('/mutate', (_req, res) => res.status(200).json({ ok: true }));

    const allowed = await request(app).post('/mutate').set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ ok: true });

    const nullOrigin = await request(app).post('/mutate').set('Origin', 'null');
    expect(nullOrigin.status).toBe(403);
    expect(nullOrigin.body.error.code).toBe('FORBIDDEN');

    const badOrigin = await request(app).post('/mutate').set('Origin', 'https://evil.example');
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('FORBIDDEN');

    const crossSite = await request(app).post('/mutate').set('Sec-Fetch-Site', 'cross-site');
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.error.code).toBe('FORBIDDEN');

    const sameOriginNoOrigin = await request(app)
      .post('/mutate')
      .set('Sec-Fetch-Site', 'same-origin');
    expect(sameOriginNoOrigin.status).toBe(200);
    expect(sameOriginNoOrigin.body).toEqual({ ok: true });

    // Headerless local client allowed when both Origin and Sec-Fetch-Site are absent
    const headerless = await request(app).post('/mutate');
    expect(headerless.status).toBe(200);
    expect(headerless.body).toEqual({ ok: true });
  });

  it('blocks unauthenticated requests via deny-by-default auth middleware', async () => {
    const app = express();
    app.use(
      createRequireAuth(async (token) =>
        token === 'valid-token' ? { userId: 1, email: 'owner@example.com' } : null,
      ),
    );
    app.get('/secret', (_req, res) => res.status(200).json({ ok: true }));

    const missing = await request(app).get('/secret');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    const invalid = await request(app).get('/secret').set('Cookie', `${SESSION_COOKIE_NAME}=bad`);
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe('UNAUTHORIZED');

    const valid = await request(app)
      .get('/secret')
      .set('Cookie', `${SESSION_COOKIE_NAME}=valid-token`);
    expect(valid.status).toBe(200);
    expect(valid.body).toEqual({ ok: true });
  });

  it('maps PostgreSQL 22P02/22007/22008 errors to 400, leaves 23514 as 500, and redacts secrets', async () => {
    const app = express();
    app.get('/bad-id', () => {
      throw Object.assign(new Error('invalid input syntax for type uuid'), { code: '22P02' });
    });
    app.get('/bad-date-syntax', () => {
      throw Object.assign(new Error('invalid input syntax for type date'), { code: '22007' });
    });
    app.get('/bad-date-range', () => {
      throw Object.assign(new Error('date/time field value out of range'), { code: '22008' });
    });
    app.get('/check-violation', () => {
      throw Object.assign(new Error('violates check constraint'), { code: '23514' });
    });
    app.use(createErrorHandler(createLogger(['super-secret-key'])));

    const badId = await request(app).get('/bad-id').expect(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const badDateSyntax = await request(app).get('/bad-date-syntax').expect(400);
    expect(badDateSyntax.body.error.code).toBe('VALIDATION_ERROR');

    const badDateRange = await request(app).get('/bad-date-range').expect(400);
    expect(badDateRange.body.error.code).toBe('VALIDATION_ERROR');

    const checkViolation = await request(app).get('/check-violation').expect(500);
    expect(checkViolation.body.error.code).toBe('INTERNAL_ERROR');

    expect(
      redactSecrets('Authorization: Bearer tok123 key=super-secret-key password=abc', [
        'super-secret-key',
      ]),
    ).toBe('Authorization: Bearer [REDACTED] key=[REDACTED] password=[REDACTED]');
  });
});
