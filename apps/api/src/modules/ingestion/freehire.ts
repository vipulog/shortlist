import type { FreehireSourceType } from '@shortlist/contracts';
import { z } from 'zod';

export const FREEHIRE_PAGE_SIZE = 100;
export const FREEHIRE_MIN_INTERVAL_MS = 500; // <= 2 req/s
export const FREEHIRE_MAX_RETRY_AFTER_MS = 30_000;
export const FREEHIRE_MAX_429_RETRIES = 2;
export const FREEHIRE_REQUEST_TIMEOUT_MS = 20_000;

const freehireItemSchema = z.object({
  public_slug: z.string().trim().min(1),
  source: z.string().trim().min(1).nullable().optional(),
  external_id: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  apply_url: z.string().nullable().optional(),
  title: z.string().trim().min(1),
  company: z.string().trim().min(1),
  location: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  posted_at: z.string().nullable().optional(),
});

const ignoredParamEntrySchema = z.union([z.string(), z.object({ param: z.string() })]);

const freehireResponseSchema = z.object({
  data: z.array(freehireItemSchema),
  meta: z.object({
    total: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().optional(),
    offset: z.number().int().nonnegative().optional(),
    ignored_params: z.array(ignoredParamEntrySchema).nullable().optional(),
    ignored_values: z
      .union([z.array(z.unknown()), z.record(z.string(), z.unknown())])
      .nullable()
      .optional(),
  }),
});

export type DiscoveredJob = {
  source: 'freehire';
  upstreamSource: string | null;
  externalId: string;
  canonicalUrl: string | null;
  applyUrl: string | null;
  title: string;
  company: string;
  location: string;
  jdText: string;
  postedAt: string | null;
};

export type ProviderRequestRecord = {
  phrase: string;
  page: number;
  offset: number;
  status: number;
  durationMs: number;
  returned: number;
  total: number | null;
};

export type SearchPhraseParams = {
  phrase: string;
  country: string;
  sourceTypes: readonly FreehireSourceType[];
  openWithinDays: number;
  countriesOnly: boolean;
  maxPagesPerPhrase: number;
  limit?: number;
  page?: number;
  offset?: number;
};

function clampPageLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return FREEHIRE_PAGE_SIZE;
  }
  return Math.max(1, Math.min(FREEHIRE_PAGE_SIZE, Math.floor(limit)));
}

export type SearchPhraseResult = {
  jobs: DiscoveredJob[];
  providerRequests: ProviderRequestRecord[];
};

export class FreehireIgnoredParamsError extends Error {
  readonly ignoredParams: string[];
  readonly ignoredValues: unknown;

  constructor(ignoredParams: string[], ignoredValues: unknown) {
    const parts: string[] = [];
    if (ignoredParams.length > 0) {
      parts.push(`ignored_params=${ignoredParams.join(',')}`);
    }
    if (hasNonEmptyIgnoredValues(ignoredValues)) {
      parts.push(`ignored_values=${JSON.stringify(ignoredValues)}`);
    }
    super(`freehire rejected query parameters (${parts.join('; ')})`);
    this.name = 'FreehireIgnoredParamsError';
    this.ignoredParams = ignoredParams;
    this.ignoredValues = ignoredValues;
  }
}

export class FreehireHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'FreehireHttpError';
    this.status = status;
  }
}

export type FreehireSleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;

export type FreehireClient = {
  searchPhrase(
    params: SearchPhraseParams,
    options?: {
      signal?: AbortSignal;
      onProviderRequest?: (record: ProviderRequestRecord) => void;
    },
  ): Promise<SearchPhraseResult>;
};

export type CreateFreehireClientOptions = {
  baseUrl: string;
  userAgent: string;
  fetchImpl?: typeof fetch;
  sleep?: FreehireSleepFn;
  now?: () => number;
  timeoutMs?: number;
};

function hasNonEmptyIgnoredValues(value: unknown): boolean {
  if (!value) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (typeof value === 'object') {
    return Object.keys(value).length > 0;
  }
  return false;
}

function parseOptionalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
}

export function resolveApplyUrl(raw: string | null | undefined, baseOrigin: string): string | null {
  if (!raw || raw.trim() === '') {
    return null;
  }
  try {
    const resolved = new URL(raw.trim(), baseOrigin);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

export function parseRetryAfterMs(headerValue: string | null, nowMs: number): number {
  if (!headerValue || headerValue.trim() === '') {
    return 1000;
  }
  const trimmed = headerValue.trim();
  const numericSeconds = Number(trimmed);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.min(FREEHIRE_MAX_RETRY_AFTER_MS, Math.round(numericSeconds * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.min(FREEHIRE_MAX_RETRY_AFTER_MS, Math.max(0, dateMs - nowMs));
  }
  return 1000;
}

export function buildFreehireSearchUrl(
  baseUrl: string,
  params: SearchPhraseParams,
  offset: number,
): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const url = new URL(`${normalizedBase}/agent/jobs/search`);

  url.searchParams.set('description_format', 'text');
  url.searchParams.set('q', params.phrase);
  url.searchParams.set('countries', params.country);
  if (params.countriesOnly) {
    url.searchParams.set('countries_only', 'true');
  }
  // Live probe (2026-12-28) showed posting_language=en returns ~5% fewer results vs unfiltered
  // (7044 vs 7412); kept enabled so English-only descriptions stay aligned with scoring prompts.
  url.searchParams.set('posting_language', 'en');
  for (const sourceType of params.sourceTypes) {
    url.searchParams.append('source_type', sourceType);
  }
  url.searchParams.set('open_within_days', String(params.openWithinDays));
  url.searchParams.set('reality', 'fresh');
  if (params.phrase.trim().length > 0) {
    url.searchParams.set('q_fields', 'title');
  } else {
    url.searchParams.set('sort', 'posted_at');
    url.searchParams.set('order', 'desc');
  }
  url.searchParams.set('limit', String(clampPageLimit(params.limit)));
  url.searchParams.set('offset', String(offset));

  return url.toString();
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function combineSignals(timeoutMs: number, external?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!external) {
    return timeoutSignal;
  }
  return AbortSignal.any([external, timeoutSignal]);
}

export function createFreehireClient(options: CreateFreehireClientOptions): FreehireClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? FREEHIRE_REQUEST_TIMEOUT_MS;
  const baseOrigin = new URL(options.baseUrl).origin;
  let lastRequestAt: number | null = null;

  async function waitForPace(signal?: AbortSignal): Promise<void> {
    if (lastRequestAt === null) {
      return;
    }
    const elapsed = now() - lastRequestAt;
    const waitMs = FREEHIRE_MIN_INTERVAL_MS - elapsed;
    if (waitMs > 0) {
      await sleep(waitMs, signal);
    }
  }

  async function searchPhrase(
    params: SearchPhraseParams,
    callOptions?: {
      signal?: AbortSignal;
      onProviderRequest?: (record: ProviderRequestRecord) => void;
    },
  ): Promise<SearchPhraseResult> {
    const jobs: DiscoveredJob[] = [];
    const providerRequests: ProviderRequestRecord[] = [];
    const emitRecord = (record: ProviderRequestRecord) => {
      providerRequests.push(record);
      callOptions?.onProviderRequest?.(record);
    };
    const maxPages = Math.max(1, params.maxPagesPerPhrase);
    const pageLimit = clampPageLimit(params.limit);
    const startPage = Math.max(0, Math.floor(params.page ?? 0));
    const startOffset = Math.max(0, Math.floor(params.offset ?? startPage * pageLimit));

    for (let i = 0; i < maxPages; i += 1) {
      const page = startPage + i;
      const offset = startOffset + i * pageLimit;
      const url = buildFreehireSearchUrl(options.baseUrl, { ...params, limit: pageLimit }, offset);

      let response: Response | undefined;
      let startedAt = 0;

      for (let retry = 0; retry <= FREEHIRE_MAX_429_RETRIES; retry += 1) {
        if (callOptions?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        await waitForPace(callOptions?.signal);
        startedAt = now();
        lastRequestAt = startedAt;

        try {
          response = await fetchImpl(url, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': options.userAgent,
            },
            signal: combineSignals(timeoutMs, callOptions?.signal),
          });
        } catch (error) {
          if (!callOptions?.signal?.aborted) {
            emitRecord({
              phrase: params.phrase,
              page,
              offset,
              status: 0,
              durationMs: Math.max(0, Math.round(now() - startedAt)),
              returned: 0,
              total: null,
            });
          }
          throw error;
        }

        if (response.status === 429 && retry < FREEHIRE_MAX_429_RETRIES) {
          const responseAt = now();
          if (!callOptions?.signal?.aborted) {
            emitRecord({
              phrase: params.phrase,
              page,
              offset,
              status: 429,
              durationMs: Math.max(0, Math.round(responseAt - startedAt)),
              returned: 0,
              total: null,
            });
          }
          const waitMs = parseRetryAfterMs(response.headers.get('retry-after'), responseAt);
          await sleep(waitMs, callOptions?.signal);
          continue;
        }
        break;
      }

      if (!response) {
        throw new FreehireHttpError(0, 'freehire request produced no response');
      }

      if (!response.ok) {
        emitRecord({
          phrase: params.phrase,
          page,
          offset,
          status: response.status,
          durationMs: Math.max(0, Math.round(now() - startedAt)),
          returned: 0,
          total: null,
        });
        throw new FreehireHttpError(
          response.status,
          `freehire returned HTTP ${response.status} for phrase "${params.phrase}"`,
        );
      }

      let parsed: z.infer<typeof freehireResponseSchema>;
      try {
        const rawPayload: unknown = await response.json();
        parsed = freehireResponseSchema.parse(rawPayload);
      } catch (error) {
        if (!callOptions?.signal?.aborted) {
          emitRecord({
            phrase: params.phrase,
            page,
            offset,
            status: response.status,
            durationMs: Math.max(0, Math.round(now() - startedAt)),
            returned: 0,
            total: null,
          });
        }
        throw error;
      }

      const durationMs = Math.max(0, Math.round(now() - startedAt));

      const rawIgnoredParams = parsed.meta.ignored_params ?? [];
      const ignoredParams = rawIgnoredParams.map((entry) =>
        typeof entry === 'string' ? entry : entry.param,
      );
      const ignoredValues = parsed.meta.ignored_values ?? undefined;
      if (ignoredParams.length > 0 || hasNonEmptyIgnoredValues(ignoredValues)) {
        emitRecord({
          phrase: params.phrase,
          page,
          offset,
          status: response.status,
          durationMs,
          returned: parsed.data.length,
          total: parsed.meta.total ?? null,
        });
        throw new FreehireIgnoredParamsError(ignoredParams, ignoredValues);
      }

      emitRecord({
        phrase: params.phrase,
        page,
        offset,
        status: response.status,
        durationMs,
        returned: parsed.data.length,
        total: parsed.meta.total ?? null,
      });

      for (const item of parsed.data) {
        const canonicalUrl = parseOptionalHttpUrl(item.url);
        jobs.push({
          source: 'freehire',
          upstreamSource: item.source ?? null,
          // Always store freehire's globally unique public_slug instead of item.external_id.
          externalId: item.public_slug,
          canonicalUrl,
          applyUrl: resolveApplyUrl(item.apply_url, baseOrigin),
          title: item.title,
          company: item.company,
          location: item.location?.trim() ?? '',
          jdText: item.description ?? '',
          postedAt: item.posted_at ?? null,
        });
      }

      const total = parsed.meta.total;
      if (
        parsed.data.length < pageLimit ||
        (total !== undefined && offset + parsed.data.length >= total)
      ) {
        break;
      }
    }

    return { jobs, providerRequests };
  }

  return { searchPhrase };
}
