import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { loadConfig } from './config.js';

const BASE_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://shortlist:shortlist@127.0.0.1:5432/shortlist_test',
};

describe('loadConfig', () => {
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
