import type { Express } from 'express';
import supertest from 'supertest';

export const DEFAULT_TEST_ORIGIN = 'http://localhost:5173';

export function createTestRequest(app: Express, origin: string = DEFAULT_TEST_ORIGIN) {
  const agent = supertest(app);
  return {
    get: (url: string) => agent.get(url).set('Origin', origin),
    post: (url: string) => agent.post(url).set('Origin', origin),
    put: (url: string) => agent.put(url).set('Origin', origin),
    patch: (url: string) => agent.patch(url).set('Origin', origin),
    delete: (url: string) => agent.delete(url).set('Origin', origin),
    raw: agent,
  };
}
