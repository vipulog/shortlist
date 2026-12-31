import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { loadConfig } from './config.js';

const BASE_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://shortlist:shortlist@127.0.0.1:5432/shortlist_test',
};

describe('loadConfig', () => {
  it.each(['development', 'test'])('keeps local origin defaults in %s', (nodeEnv) => {
    expect(loadConfig({ ...BASE_ENV, NODE_ENV: nodeEnv }).appOrigins).toContain(
      'http://localhost:5173',
    );
  });

  describe('production origins', () => {
    const production = { ...BASE_ENV, NODE_ENV: 'production' };

    it('allows explicit loopback HTTP origins with secure cookies off', () => {
      const origins = ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://[::1]'];
      expect(loadConfig({ ...production, APP_ORIGINS: origins.join(', ') })).toMatchObject({
        appOrigins: origins,
        cookieSecure: false,
      });
    });

    it('accepts exact HTTPS origins with secure cookies on', () => {
      const origin = 'https://jobs.example.org:8443';
      expect(
        loadConfig({ ...production, APP_ORIGINS: origin, COOKIE_SECURE: 'true' }),
      ).toMatchObject({
        appOrigins: [origin],
        cookieSecure: true,
      });
    });

    it.each([
      [undefined, 'false'],
      ['', 'false'],
      ['http://localhost:3000,', 'false'],
      ['http://localhost:3000,http://jobs.example.org', 'false'],
      ['https://jobs.example.org', 'false'],
      ['http://localhost:3000', 'true'],
      ['https://jobs.example.org,http://localhost:3000', 'true'],
      ['https://jobs.example.org/', 'true'],
      ['https://jobs.example.org/path', 'true'],
      ['https://jobs.example.org:443', 'true'],
      ['https://user@jobs.example.org', 'true'],
      ['https://*.example.org', 'true'],
      ['ftp://jobs.example.org', 'true'],
      ['null', 'true'],
    ])('rejects APP_ORIGINS=%s with COOKIE_SECURE=%s', (origins, secure) => {
      expect(() =>
        loadConfig({ ...production, APP_ORIGINS: origins, COOKIE_SECURE: secure }),
      ).toThrow(/APP_ORIGINS/);
    });
  });

  it.each(['0', '-1', '1.5'])('rejects MAX_RESUME_PAGES=%s', (value) => {
    expect(() => loadConfig({ ...BASE_ENV, MAX_RESUME_PAGES: value })).toThrow(ZodError);
  });

  it('allows MAX_RESUME_BYTES up to 5242880 and rejects 5242881', () => {
    expect(loadConfig(BASE_ENV).maxResumeBytes).toBe(5242880);
    expect(loadConfig({ ...BASE_ENV, MAX_RESUME_BYTES: '5242880' }).maxResumeBytes).toBe(5242880);
    expect(() => loadConfig({ ...BASE_ENV, MAX_RESUME_BYTES: '5242881' })).toThrow(ZodError);
  });

  it('restricts FREEHIRE_BASE_URL and FREEHIRE_HEALTH_URL to http(s)', () => {
    expect(
      loadConfig({
        ...BASE_ENV,
        FREEHIRE_BASE_URL: 'http://127.0.0.1:4199/api/v1',
        FREEHIRE_HEALTH_URL: 'https://freehire.me/health',
      }),
    ).toMatchObject({
      freehireBaseUrl: 'http://127.0.0.1:4199/api/v1',
      freehireHealthUrl: 'https://freehire.me/health',
    });

    for (const badUrl of [
      'ftp://example.com/api',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'not-a-url',
      '',
    ]) {
      expect(() => loadConfig({ ...BASE_ENV, FREEHIRE_BASE_URL: badUrl })).toThrow(ZodError);
      expect(() => loadConfig({ ...BASE_ENV, FREEHIRE_HEALTH_URL: badUrl })).toThrow(ZodError);
    }
  });
});
