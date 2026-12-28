import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, apiRequest } from './api-client.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiRequest', () => {
  it('returns undefined on 204 responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );

    await expect(apiRequest<void>('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('omits Content-Type header when sending FormData', async () => {
    let capturedHeaders: Headers | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedHeaders = new Headers(init?.headers);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const formData = new FormData();
    formData.append('label', 'Backend Resume');
    await apiRequest('/api/resumes', { method: 'POST', body: formData });

    expect(capturedHeaders?.has('Content-Type')).toBe(false);
  });

  it('skips unauthorized redirect handler on auth bootstrap endpoints', async () => {
    const onUnauthorized = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    await expect(apiRequest('/api/auth/me', { onUnauthorized })).rejects.toBeInstanceOf(
      ApiClientError,
    );
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(apiRequest('/api/jobs', { onUnauthorized })).rejects.toBeInstanceOf(
      ApiClientError,
    );
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
