import { expect, test } from '@playwright/test';

test('owner deep links revalidate HTML and reference immutable assets', async ({ request }) => {
  const response = await request.get('/pipeline', { headers: { Accept: 'text/html' } });
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('no-cache');
  expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  const script = (await response.text()).match(/src="(\/assets\/[^"]+\.js)"/);
  expect(script).toBeTruthy();
  const asset = await request.get(script![1]!);
  expect(asset.status()).toBe(200);
  expect(asset.headers()['content-type']).toContain('javascript');
  expect(asset.headers()['cache-control']).toContain('immutable');
});

test('API and missing files never fall back to owner HTML', async ({ request }) => {
  for (const path of ['/api', '/api/unknown', '/assets/missing', '/data/resumes/private.pdf']) {
    const response = await request.get(path, { headers: { Accept: 'text/html' } });
    expect(response.status()).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  }
  const status = await request.get('/api/auth/status');
  expect(status.headers()['cache-control']).toBe('no-store');
});
