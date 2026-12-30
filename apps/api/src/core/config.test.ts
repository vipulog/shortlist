import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { loadConfig } from './config.js';

const BASE_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://shortlist:shortlist@127.0.0.1:5432/shortlist_test',
};

describe('loadConfig', () => {
  it('allows MAX_RESUME_BYTES up to 5242880 and rejects 5242881', () => {
    expect(loadConfig(BASE_ENV).maxResumeBytes).toBe(5242880);
    expect(loadConfig({ ...BASE_ENV, MAX_RESUME_BYTES: '5242880' }).maxResumeBytes).toBe(5242880);
    expect(() => loadConfig({ ...BASE_ENV, MAX_RESUME_BYTES: '5242881' })).toThrow(ZodError);
  });
});
