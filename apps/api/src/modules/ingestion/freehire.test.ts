import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { startStubServer, type StubServer } from '../../../tests/helpers/stub-server.js';
import {
  FREEHIRE_MAX_429_RETRIES,
  FREEHIRE_MAX_RETRY_AFTER_MS,
  FREEHIRE_PAGE_SIZE,
  FreehireHttpError,
  FreehireIgnoredParamsError,
  buildFreehireSearchUrl,
  createFreehireClient,
  parseRetryAfterMs,
  resolveApplyUrl,
  type ProviderRequestRecord,
} from './freehire.js';

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../tests/fixtures',
);

describe('freehire helpers', () => {
  it('builds search query with required params and omits unsupported params', () => {
    const urlStr = buildFreehireSearchUrl(
      'https://freehire.me/api/v1/',
      {
        phrase: 'backend engineer',
        country: 'in',
        sourceTypes: ['ats', 'company'],
        openWithinDays: 14,
        countriesOnly: false,
        maxPagesPerPhrase: 3,
      },
      100,
    );
    const url = new URL(urlStr);

    expect(url.pathname).toBe('/api/v1/agent/jobs/search');
    expect(url.searchParams.get('description_format')).toBe('text');
    expect(url.searchParams.get('q')).toBe('backend engineer');
    expect(url.searchParams.get('countries')).toBe('in');
    expect(url.searchParams.has('regions')).toBe(false);
    expect(url.searchParams.has('countries_only')).toBe(false);
    expect(url.searchParams.get('posting_language')).toBe('en');
    expect(url.searchParams.getAll('source_type')).toEqual(['ats', 'company']);
    expect(url.searchParams.get('open_within_days')).toBe('14');
    expect(url.searchParams.get('reality')).toBe('fresh');
    expect(url.searchParams.get('q_fields')).toBe('title');
    expect(url.searchParams.has('sort')).toBe(false);
    expect(url.searchParams.has('order')).toBe(false);
    expect(url.searchParams.get('limit')).toBe('100');
    expect(url.searchParams.get('offset')).toBe('100');
    expect(url.searchParams.has('is_tech')).toBe(false);
    expect(url.searchParams.has('experience_include_unspecified')).toBe(false);
    expect(url.searchParams.has('seniority_include_unspecified')).toBe(false);
  });

  it('falls back to posted_at ordering only when q is blank', () => {
    const url = new URL(
      buildFreehireSearchUrl(
        'https://freehire.me/api/v1',
        {
          phrase: '   ',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        0,
      ),
    );
    expect(url.searchParams.has('q_fields')).toBe(false);
    expect(url.searchParams.get('sort')).toBe('posted_at');
    expect(url.searchParams.get('order')).toBe('desc');
  });

  it('includes countries_only=true only when enabled', () => {
    const url = new URL(
      buildFreehireSearchUrl(
        'https://freehire.me/api/v1',
        {
          phrase: 'go',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 7,
          countriesOnly: true,
          maxPagesPerPhrase: 1,
        },
        0,
      ),
    );
    expect(url.searchParams.get('countries_only')).toBe('true');
  });

  it('resolves relative apply_url against origin and rejects non-http(s) schemes', () => {
    expect(resolveApplyUrl('/api/v1/go/slug?src=web', 'https://freehire.me')).toBe(
      'https://freehire.me/api/v1/go/slug?src=web',
    );
    expect(resolveApplyUrl('https://jobs.example.com/1', 'https://freehire.me')).toBe(
      'https://jobs.example.com/1',
    );
    expect(resolveApplyUrl('javascript:alert(1)', 'https://freehire.me')).toBeNull();
    expect(resolveApplyUrl('', 'https://freehire.me')).toBeNull();
  });

  it('caps Retry-After values at 30 seconds', () => {
    expect(parseRetryAfterMs('5', 1000)).toBe(5000);
    expect(parseRetryAfterMs('120', 1000)).toBe(FREEHIRE_MAX_RETRY_AFTER_MS);
    expect(parseRetryAfterMs(null, 1000)).toBe(1000);
  });
});

describe('createFreehireClient', () => {
  let stub: StubServer | undefined;

  afterEach(async () => {
    if (stub) {
      await stub.close();
      stub = undefined;
    }
  });

  it('maps fixture response using public_slug, upstreamSource, empty url as null, and origin-resolved apply_url', async () => {
    const fixture = await readFile(path.join(FIXTURES_DIR, 'freehire-search.json'), 'utf8');
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixture);
    });

    const client = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
    });

    const result = await client.searchPhrase({
      phrase: 'software engineer',
      country: 'in',
      sourceTypes: ['ats', 'company'],
      openWithinDays: 14,
      countriesOnly: false,
      maxPagesPerPhrase: 3,
    });

    expect(stub.requests[0]?.headers['user-agent']).toBe('shortlist-test/0.1');
    expect(result.jobs).toHaveLength(2);
    expect(result.jobs[0]).toMatchObject({
      source: 'freehire',
      externalId: 'software-engineer-go-example-abcd1234',
      upstreamSource: 'betterteam',
      canonicalUrl: null,
      applyUrl: `${stub.baseUrl}/api/v1/go/software-engineer-go-example-abcd1234?src=web`,
    });
    expect(result.jobs[1]?.externalId).toBe('senior-typescript-engineer-acme-efgh5678');
    expect(result.jobs[1]?.upstreamSource).toBe('greenhouse');
    expect(result.jobs[1]?.canonicalUrl).toBe(
      'https://boards.greenhouse.io/acme/jobs/42?utm_source=freehire',
    );
  });

  it('drops malformed, relative, and non-http(s) item urls to null without aborting sibling items', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            {
              public_slug: 'bad-malformed',
              source: 'lever',
              url: 'not a valid url',
              apply_url: '/api/v1/go/bad-malformed',
              title: 'Malformed URL Role',
              company: 'Acme',
              location: 'IN',
              description: 'JD',
            },
            {
              public_slug: 'bad-js',
              source: 'lever',
              url: 'javascript:alert(1)',
              apply_url: '/api/v1/go/bad-js',
              title: 'JS URL Role',
              company: 'Acme',
              location: 'IN',
              description: 'JD',
            },
            {
              public_slug: 'bad-ftp',
              source: 'lever',
              url: 'ftp://files.example.com/job/1',
              apply_url: '/api/v1/go/bad-ftp',
              title: 'FTP URL Role',
              company: 'Acme',
              location: 'IN',
              description: 'JD',
            },
            {
              public_slug: 'bad-relative',
              source: 'lever',
              url: '/jobs/relative-path',
              apply_url: '/api/v1/go/bad-relative',
              title: 'Relative URL Role',
              company: 'Acme',
              location: 'IN',
              description: 'JD',
            },
            {
              public_slug: 'good-http',
              source: 'lever',
              url: '  http://jobs.example.com/role-1  ',
              apply_url: '/api/v1/go/good-http',
              title: 'HTTP URL Role',
              company: 'Acme',
              location: 'IN',
              description: 'JD',
            },
            {
              public_slug: 'good-https',
              source: 'greenhouse',
              url: 'https://boards.greenhouse.io/acme/jobs/99',
              apply_url: '/api/v1/go/good-https',
              title: 'HTTPS URL Role',
              company: 'Acme',
              location: 'IN',
              description: 'JD',
            },
          ],
          meta: { total: 6, limit: 100, offset: 0 },
        }),
      );
    });

    const client = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
    });

    const result = await client.searchPhrase({
      phrase: 'engineer',
      country: 'in',
      sourceTypes: ['ats'],
      openWithinDays: 14,
      countriesOnly: false,
      maxPagesPerPhrase: 1,
    });

    expect(
      result.jobs.map((job) => ({ externalId: job.externalId, canonicalUrl: job.canonicalUrl })),
    ).toEqual([
      { externalId: 'bad-malformed', canonicalUrl: null },
      { externalId: 'bad-js', canonicalUrl: null },
      { externalId: 'bad-ftp', canonicalUrl: null },
      { externalId: 'bad-relative', canonicalUrl: null },
      { externalId: 'good-http', canonicalUrl: 'http://jobs.example.com/role-1' },
      { externalId: 'good-https', canonicalUrl: 'https://boards.greenhouse.io/acme/jobs/99' },
    ]);
  });

  it('paces pagination at <= 2 req/s and stops at maxPagesPerPhrase', async () => {
    const sleeps: number[] = [];
    let clock = 1000;

    stub = await startStubServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const offset = Number(url.searchParams.get('offset') ?? '0');
      const items = Array.from({ length: FREEHIRE_PAGE_SIZE }, (_, index) => ({
        public_slug: `job-${offset + index}`,
        source: 'lever',
        url: '',
        apply_url: `/api/v1/go/job-${offset + index}`,
        title: `Engineer ${offset + index}`,
        company: 'Acme',
        location: 'IN',
        description: 'Build reliable APIs.',
        posted_at: '2026-12-28T00:00:00Z',
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: items,
          meta: { total: 500, limit: FREEHIRE_PAGE_SIZE, offset },
        }),
      );
    });

    const client = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist/0.1',
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    const result = await client.searchPhrase({
      phrase: 'engineer',
      country: 'in',
      sourceTypes: ['ats'],
      openWithinDays: 14,
      countriesOnly: false,
      maxPagesPerPhrase: 2,
    });

    expect(stub.requests).toHaveLength(2);
    expect(result.jobs).toHaveLength(200);
    expect(sleeps).toEqual([500]);
    expect(stub.requests[0]?.url).toContain('offset=0');
    expect(stub.requests[1]?.url).toContain('offset=100');
  });

  it('respects custom per-call limit and stops when fewer than requested limit return', async () => {
    stub = await startStubServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const limit = Number(url.searchParams.get('limit') ?? '0');
      const returned = Math.max(0, limit - 1);
      const items = Array.from({ length: returned }, (_, index) => ({
        public_slug: `custom-${index}`,
        source: 'lever',
        url: '',
        apply_url: `/api/v1/go/custom-${index}`,
        title: `Role ${index}`,
        company: 'Acme',
        location: 'IN',
        description: 'JD',
        posted_at: '2026-12-28T00:00:00Z',
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: items, meta: { total: 500, limit, offset: 0 } }));
    });

    const client = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist/0.1',
      sleep: async () => undefined,
    });

    const result = await client.searchPhrase({
      phrase: 'backend',
      country: 'in',
      sourceTypes: ['ats'],
      openWithinDays: 14,
      countriesOnly: false,
      maxPagesPerPhrase: 3,
      limit: 42,
    });

    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]?.url).toContain('limit=42');
    expect(result.jobs).toHaveLength(41);
    expect(result.providerRequests[0]).toMatchObject({ returned: 41, total: 500, page: 0 });
  });

  it('retries 429 honoring capped Retry-After header and emits intermediate 429 telemetry', async () => {
    const sleeps: number[] = [];
    const callbackRecords: ProviderRequestRecord[] = [];
    let calls = 0;
    let clock = 10_000;
    const fixture = await readFile(path.join(FIXTURES_DIR, 'freehire-search.json'), 'utf8');

    stub = await startStubServer((_req, res) => {
      calls += 1;
      if (calls === 1) {
        clock += 25;
        res.writeHead(429, { 'Retry-After': '90', 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'rate limited' }));
        return;
      }
      clock += 40;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixture);
    });

    const client = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist/0.1',
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    const result = await client.searchPhrase(
      {
        phrase: 'node',
        country: 'in',
        sourceTypes: ['ats'],
        openWithinDays: 14,
        countriesOnly: false,
        maxPagesPerPhrase: 1,
      },
      { onProviderRequest: (record) => callbackRecords.push(record) },
    );

    const expectedRecords: ProviderRequestRecord[] = [
      {
        phrase: 'node',
        page: 0,
        offset: 0,
        status: 429,
        durationMs: 25,
        returned: 0,
        total: null,
      },
      {
        phrase: 'node',
        page: 0,
        offset: 0,
        status: 200,
        durationMs: 40,
        returned: 2,
        total: 2,
      },
    ];
    expect(calls).toBe(2);
    expect(sleeps).toEqual([FREEHIRE_MAX_RETRY_AFTER_MS]);
    expect(result.jobs).toHaveLength(2);
    expect(callbackRecords).toEqual(expectedRecords);
    expect(result.providerRequests).toEqual(expectedRecords);
  });

  it('emits 429 records for all attempts when retries exhaust', async () => {
    const callbackRecords: ProviderRequestRecord[] = [];
    const sleeps: number[] = [];
    const attemptDurations = [10, 20, 30];
    let calls = 0;
    let clock = 5_000;

    const client = createFreehireClient({
      baseUrl: 'https://freehire.example/api/v1',
      userAgent: 'shortlist-test/0.1',
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      fetchImpl: async () => {
        clock += attemptDurations[calls] ?? 0;
        calls += 1;
        return new Response(JSON.stringify({ error: 'rate limited' }), {
          status: 429,
          headers: { 'Retry-After': '1', 'Content-Type': 'application/json' },
        });
      },
    });

    await expect(
      client.searchPhrase(
        {
          phrase: 'exhaust',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest: (record) => callbackRecords.push(record) },
      ),
    ).rejects.toBeInstanceOf(FreehireHttpError);

    expect(calls).toBe(FREEHIRE_MAX_429_RETRIES + 1);
    expect(sleeps).toEqual([1000, 1000]);
    expect(callbackRecords).toEqual(
      attemptDurations.map((durationMs) => ({
        phrase: 'exhaust',
        page: 0,
        offset: 0,
        status: 429,
        durationMs,
        returned: 0,
        total: null,
      })),
    );
  });

  it('suppresses intermediate 429 record when caller aborts before retry handling', async () => {
    const controller = new AbortController();
    const callbackRecords: ProviderRequestRecord[] = [];
    const sleeps: number[] = [];

    const client = createFreehireClient({
      baseUrl: 'https://freehire.example/api/v1',
      userAgent: 'shortlist-test/0.1',
      sleep: async (ms, signal) => {
        sleeps.push(ms);
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
      },
      fetchImpl: async () => {
        controller.abort();
        return new Response(JSON.stringify({ error: 'rate limited' }), {
          status: 429,
          headers: { 'Retry-After': '5', 'Content-Type': 'application/json' },
        });
      },
    });

    await expect(
      client.searchPhrase(
        {
          phrase: 'abort429',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { signal: controller.signal, onProviderRequest: (record) => callbackRecords.push(record) },
      ),
    ).rejects.toThrow('Aborted');

    expect(callbackRecords).toEqual([]);
    expect(sleeps).toEqual([5000]);
  });

  it('measures durationMs after response.json() finishes for 2xx, ignored params, malformed JSON, and invalid schema', async () => {
    const callbackRecords: ProviderRequestRecord[] = [];
    let clock = 1_000;
    const onProviderRequest = (record: ProviderRequestRecord) => callbackRecords.push(record);

    const makeClient = (
      headerMs: number,
      status: number,
      ok: boolean,
      readBody: () => Promise<unknown>,
    ) =>
      createFreehireClient({
        baseUrl: 'https://freehire.example/api/v1',
        userAgent: 'shortlist-test/0.1',
        now: () => clock,
        sleep: async () => undefined,
        fetchImpl: async () => {
          clock += headerMs;
          return {
            ok,
            status,
            headers: new Headers(),
            json: readBody,
          } as unknown as Response;
        },
      });

    const params = (phrase: string) => ({
      phrase,
      country: 'in',
      sourceTypes: ['ats'] as const,
      openWithinDays: 14,
      countriesOnly: false,
      maxPagesPerPhrase: 1,
    });

    const okResult = await makeClient(10, 200, true, async () => {
      clock += 140;
      return { data: [], meta: { total: 0 } };
    }).searchPhrase(params('ok200'), { onProviderRequest });
    expect(okResult.providerRequests[0]?.durationMs).toBe(150);

    await expect(
      makeClient(10, 200, true, async () => {
        clock += 80;
        return { data: [], meta: { total: 0, ignored_params: ['reality'] } };
      }).searchPhrase(params('ignored200'), { onProviderRequest }),
    ).rejects.toBeInstanceOf(FreehireIgnoredParamsError);

    await expect(
      makeClient(10, 200, true, async () => {
        clock += 90;
        throw new SyntaxError('Unexpected token');
      }).searchPhrase(params('badjson200'), { onProviderRequest }),
    ).rejects.toThrow(SyntaxError);

    await expect(
      makeClient(10, 200, true, async () => {
        clock += 65;
        return { data: 'invalid', meta: {} };
      }).searchPhrase(params('badschema200'), { onProviderRequest }),
    ).rejects.toThrow();

    await expect(
      makeClient(15, 500, false, async () => {
        clock += 500;
        return {};
      }).searchPhrase(params('err500'), { onProviderRequest }),
    ).rejects.toBeInstanceOf(FreehireHttpError);

    expect(callbackRecords).toEqual([
      { phrase: 'ok200', page: 0, offset: 0, status: 200, durationMs: 150, returned: 0, total: 0 },
      {
        phrase: 'ignored200',
        page: 0,
        offset: 0,
        status: 200,
        durationMs: 90,
        returned: 0,
        total: 0,
      },
      {
        phrase: 'badjson200',
        page: 0,
        offset: 0,
        status: 200,
        durationMs: 100,
        returned: 0,
        total: null,
      },
      {
        phrase: 'badschema200',
        page: 0,
        offset: 0,
        status: 200,
        durationMs: 75,
        returned: 0,
        total: null,
      },
      {
        phrase: 'err500',
        page: 0,
        offset: 0,
        status: 500,
        durationMs: 15,
        returned: 0,
        total: null,
      },
    ]);
  });

  it('throws FreehireIgnoredParamsError on string or object ignored_params and ignored_values, while allowing null', async () => {
    let mode: 'params' | 'objects' | 'values' | 'null' = 'params';
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const meta =
        mode === 'params'
          ? { total: 0, ignored_params: ['reality'] }
          : mode === 'objects'
            ? {
                total: 0,
                ignored_params: [{ param: 'sort', reason: 'unsupported' }, 'q_fields'],
              }
            : mode === 'values'
              ? { total: 0, ignored_values: { source_type: ['unknown'] } }
              : { total: 0, ignored_params: null, ignored_values: null };
      res.end(JSON.stringify({ data: [], meta }));
    });

    const client = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist/0.1',
      sleep: async () => undefined,
    });

    await expect(
      client.searchPhrase({
        phrase: 'node',
        country: 'in',
        sourceTypes: ['ats'],
        openWithinDays: 14,
        countriesOnly: false,
        maxPagesPerPhrase: 1,
      }),
    ).rejects.toMatchObject({
      name: 'FreehireIgnoredParamsError',
      ignoredParams: ['reality'],
      message: expect.stringContaining('ignored_params=reality'),
    });

    mode = 'objects';
    await expect(
      client.searchPhrase({
        phrase: 'node',
        country: 'in',
        sourceTypes: ['ats'],
        openWithinDays: 14,
        countriesOnly: false,
        maxPagesPerPhrase: 1,
      }),
    ).rejects.toMatchObject({
      name: 'FreehireIgnoredParamsError',
      ignoredParams: ['sort', 'q_fields'],
      message: expect.stringContaining('ignored_params=sort,q_fields'),
    });

    mode = 'values';
    await expect(
      client.searchPhrase({
        phrase: 'node',
        country: 'in',
        sourceTypes: ['ats'],
        openWithinDays: 14,
        countriesOnly: false,
        maxPagesPerPhrase: 1,
      }),
    ).rejects.toBeInstanceOf(FreehireIgnoredParamsError);

    mode = 'null';
    const empty = await client.searchPhrase({
      phrase: 'node',
      country: 'in',
      sourceTypes: ['ats'],
      openWithinDays: 14,
      countriesOnly: false,
      maxPagesPerPhrase: 1,
    });
    expect(empty.jobs).toEqual([]);
  });

  it('emits provider request records via callback on network, timeout, HTTP, malformed 200, and ignored errors without emitting on caller abort', async () => {
    const records: Array<{ status: number; returned: number; phrase: string }> = [];
    const onProviderRequest = (record: { status: number; returned: number; phrase: string }) => {
      records.push({ status: record.status, returned: record.returned, phrase: record.phrase });
    };

    const networkClient = createFreehireClient({
      baseUrl: 'https://freehire.example/api/v1',
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
      fetchImpl: async () => {
        throw new TypeError('network down');
      },
    });
    await expect(
      networkClient.searchPhrase(
        {
          phrase: 'net',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest },
      ),
    ).rejects.toThrow('network down');

    const timeoutClient = createFreehireClient({
      baseUrl: 'https://freehire.example/api/v1',
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
      timeoutMs: 10,
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Timed out', 'TimeoutError'));
          });
        }),
    });
    await expect(
      timeoutClient.searchPhrase(
        {
          phrase: 'timeout',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest },
      ),
    ).rejects.toThrow('Timed out');

    const controller = new AbortController();
    controller.abort();
    const abortClient = createFreehireClient({
      baseUrl: 'https://freehire.example/api/v1',
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
      fetchImpl: async () => {
        throw new DOMException('Aborted', 'AbortError');
      },
    });
    await expect(
      abortClient.searchPhrase(
        {
          phrase: 'aborted',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { signal: controller.signal, onProviderRequest },
      ),
    ).rejects.toThrow('Aborted');

    stub = await startStubServer((req, res) => {
      if (req.url?.includes('q=http500')) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end('{}');
        return;
      }
      if (req.url?.includes('q=badjson')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{not-json');
        return;
      }
      if (req.url?.includes('q=badschema')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: 'not-an-array', meta: {} }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [], meta: { total: 0, ignored_params: ['reality'] } }));
    });
    const httpClient = createFreehireClient({
      baseUrl: `${stub.baseUrl}/api/v1`,
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
    });
    await expect(
      httpClient.searchPhrase(
        {
          phrase: 'http500',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest },
      ),
    ).rejects.toThrow('HTTP 500');
    await expect(
      httpClient.searchPhrase(
        {
          phrase: 'badjson',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest },
      ),
    ).rejects.toThrow(SyntaxError);
    await expect(
      httpClient.searchPhrase(
        {
          phrase: 'badschema',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest },
      ),
    ).rejects.toThrow();
    await expect(
      httpClient.searchPhrase(
        {
          phrase: 'ignored',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { onProviderRequest },
      ),
    ).rejects.toBeInstanceOf(FreehireIgnoredParamsError);

    const bodyAbortController = new AbortController();
    const bodyAbortClient = createFreehireClient({
      baseUrl: 'https://freehire.example/api/v1',
      userAgent: 'shortlist-test/0.1',
      sleep: async () => undefined,
      fetchImpl: async () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => {
            bodyAbortController.abort();
            throw new DOMException('Aborted mid-body', 'AbortError');
          },
        }) as unknown as Response,
    });
    await expect(
      bodyAbortClient.searchPhrase(
        {
          phrase: 'bodyabort',
          country: 'in',
          sourceTypes: ['ats'],
          openWithinDays: 14,
          countriesOnly: false,
          maxPagesPerPhrase: 1,
        },
        { signal: bodyAbortController.signal, onProviderRequest },
      ),
    ).rejects.toThrow('Aborted mid-body');

    expect(records).toEqual([
      { status: 0, returned: 0, phrase: 'net' },
      { status: 0, returned: 0, phrase: 'timeout' },
      { status: 500, returned: 0, phrase: 'http500' },
      { status: 200, returned: 0, phrase: 'badjson' },
      { status: 200, returned: 0, phrase: 'badschema' },
      { status: 200, returned: 0, phrase: 'ignored' },
    ]);
  });
});
