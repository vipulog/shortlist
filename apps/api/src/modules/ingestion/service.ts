import {
  formatTruncationSentinel,
  type IngestCounts,
  type IngestRunDto,
  type IngestStatus,
  type IngestTrigger,
  type JobSource,
  type PreferencesDto,
  type ScoringStatus,
} from '@shortlist/contracts';
import type pg from 'pg';
import { AppError, type AppConfig, type Logger } from '../../core/index.js';
import { isTitleExcluded as defaultIsTitleExcluded } from '../jobs/index.js';
import type { BatchScoreResult, JobForScoring } from '../matching/index.js';
import {
  FREEHIRE_PAGE_SIZE,
  FreehireIgnoredParamsError,
  createFreehireClient,
  type FreehireClient,
  type ProviderRequestRecord,
} from './freehire.js';

export { defaultIsTitleExcluded };

export function allocatePageZeroLimits(phraseCount: number, maxFetchedPerRun: number): number[] {
  if (phraseCount <= 0 || maxFetchedPerRun <= 0) {
    return [];
  }
  const cap = Math.floor(maxFetchedPerRun);
  const base = Math.floor(cap / phraseCount);
  const remainder = cap % phraseCount;
  return Array.from({ length: phraseCount }, (_, index) => {
    const share = base + (index < remainder ? 1 : 0);
    return Math.max(1, Math.min(FREEHIRE_PAGE_SIZE, share));
  });
}

export const MAX_INGEST_ERRORS = 50;
export const MAX_INGEST_ERROR_CHARS = 400;
export const INTERRUPTED_BY_RESTART = 'interrupted_by_restart';

export type UpsertJobInput = {
  source: JobSource;
  upstreamSource?: string | null | undefined;
  externalId?: string | null | undefined;
  canonicalUrl?: string | null | undefined;
  applyUrl?: string | null | undefined;
  title: string;
  company: string;
  location?: string | undefined;
  jdText: string;
  postedAt?: Date | string | null | undefined;
  ingestRunId?: string | null | undefined;
};

export type IngestionServiceDeps = {
  pool: pg.Pool;
  config: AppConfig;
  logger: Logger;
  getPreferences: (pool: pg.Pool) => Promise<Omit<PreferencesDto, 'runLimits' | 'resumeLimits'>>;
  upsertDiscoveredJob: (
    pool: pg.Pool,
    input: UpsertJobInput,
  ) => Promise<{ jobId: string; created: boolean }>;
  listJobsForScoring: (
    pool: pg.Pool,
    statuses: readonly ScoringStatus[],
    limit: number,
  ) => Promise<JobForScoring[]>;
  countJobsByScoringStatus: (pool: pg.Pool, statuses: readonly ScoringStatus[]) => Promise<number>;
  scoreBatch: (
    jobs: readonly JobForScoring[],
    options?: { signal?: AbortSignal },
  ) => Promise<BatchScoreResult>;
  isTitleExcluded?: (title: string, excludedWords: readonly string[]) => boolean;
  freehireClient?: FreehireClient;
  shutdownSignal?: AbortSignal;
};

export type IngestionService = {
  startRun(trigger: IngestTrigger): Promise<{ runId: string }>;
  listRuns(limit?: number): Promise<IngestRunDto[]>;
  getRunById(runId: string): Promise<IngestRunDto | null>;
  waitForRun(runId: string): Promise<void>;
  waitForAll(): Promise<void>;
};

type IngestRunRow = {
  id: string;
  trigger: IngestTrigger;
  status: IngestStatus;
  phrases_json: string[];
  counts_json: IngestCounts;
  fetch_capped: boolean;
  provider_requests_json: Record<string, unknown>[];
  llm_calls: number;
  llm_input_tokens: number;
  llm_output_tokens: number;
  errors_json: string[];
  started_at: Date;
  finished_at: Date | null;
};

function emptyCounts(): IngestCounts {
  return {
    fetched: 0,
    droppedExcluded: 0,
    deduped: 0,
    inserted: 0,
    scored: 0,
    failedScoring: 0,
    deferredBacklog: 0,
  };
}

function mapRunRow(row: IngestRunRow): IngestRunDto {
  return {
    id: row.id,
    trigger: row.trigger,
    status: row.status,
    phrases: Array.isArray(row.phrases_json) ? row.phrases_json : [],
    counts: {
      fetched: row.counts_json?.fetched ?? 0,
      droppedExcluded: row.counts_json?.droppedExcluded ?? 0,
      deduped: row.counts_json?.deduped ?? 0,
      inserted: row.counts_json?.inserted ?? 0,
      scored: row.counts_json?.scored ?? 0,
      failedScoring: row.counts_json?.failedScoring ?? 0,
      deferredBacklog: row.counts_json?.deferredBacklog ?? 0,
    },
    fetchCapped: row.fetch_capped,
    providerRequests: Array.isArray(row.provider_requests_json) ? row.provider_requests_json : [],
    llmCalls: row.llm_calls,
    llmInputTokens: row.llm_input_tokens,
    llmOutputTokens: row.llm_output_tokens,
    errors: Array.isArray(row.errors_json) ? row.errors_json : [],
    startedAt: row.started_at.toISOString(),
    finishedAt: row.finished_at ? row.finished_at.toISOString() : null,
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')
  );
}

function formatSafeError(logger: Logger, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return logger.redact(raw).slice(0, MAX_INGEST_ERROR_CHARS);
}

function pushCappedError(errors: string[], message: string): boolean {
  if (errors.length < MAX_INGEST_ERRORS) {
    errors.push(message.slice(0, MAX_INGEST_ERROR_CHARS));
    return true;
  }
  return false;
}

export function withTruncationSentinel(
  errors: readonly string[],
  suppressedErrors: number,
): string[] {
  if (suppressedErrors <= 0) {
    return [...errors];
  }
  return [...errors, formatTruncationSentinel(suppressedErrors)];
}

export function computeTerminalStatus(params: {
  counts: IngestCounts;
  errors: readonly string[];
  fatalAbort: boolean;
  aborted: boolean;
}): Exclude<IngestStatus, 'running'> {
  const anyWorkSucceeded =
    params.counts.fetched > 0 || params.counts.inserted > 0 || params.counts.scored > 0;
  const hasProblems =
    params.errors.length > 0 ||
    params.counts.failedScoring > 0 ||
    params.fatalAbort ||
    params.aborted;

  if (!hasProblems) {
    return 'completed';
  }
  if (anyWorkSucceeded) {
    return 'partial';
  }
  return 'failed';
}

// Marks only running ingest_runs rows as failed on server boot; pending jobs stay untouched.
// Keeps any trailing truncation sentinel at the end of errors_json.
export async function sweepInterruptedRuns(pool: pg.Pool): Promise<number> {
  const result = await pool.query(
    `UPDATE ingest_runs
     SET status = 'failed',
         finished_at = now(),
         errors_json = CASE
           WHEN jsonb_typeof(errors_json) = 'array'
             AND jsonb_array_length(errors_json) > 0
             AND (errors_json ->> -1) ~ '^\\.\\.\\. \\([1-9][0-9]* additional errors? truncated\\)$'
           THEN (errors_json - (jsonb_array_length(errors_json) - 1))
                || $1::jsonb
                || jsonb_build_array(errors_json -> -1)
           ELSE errors_json || $1::jsonb
         END
     WHERE status = 'running'`,
    [JSON.stringify([INTERRUPTED_BY_RESTART])],
  );
  return result.rowCount ?? 0;
}

export function createIngestionService(deps: IngestionServiceDeps): IngestionService {
  const freehireClient =
    deps.freehireClient ??
    createFreehireClient({
      baseUrl: deps.config.freehireBaseUrl,
      userAgent: deps.config.freehireUserAgent,
    });
  const isTitleExcluded = deps.isTitleExcluded ?? defaultIsTitleExcluded;
  const activeRuns = new Map<string, Promise<void>>();

  async function persistRunProgress(
    runId: string,
    payload: {
      phrases: readonly string[];
      counts: IngestCounts;
      fetchCapped: boolean;
      providerRequests: readonly ProviderRequestRecord[];
      llmCalls: number;
      llmInputTokens: number;
      llmOutputTokens: number;
      errors: readonly string[];
    },
  ): Promise<void> {
    await deps.pool.query(
      `UPDATE ingest_runs
       SET phrases_json = $2::jsonb,
           counts_json = $3::jsonb,
           fetch_capped = $4,
           provider_requests_json = $5::jsonb,
           llm_calls = $6,
           llm_input_tokens = $7,
           llm_output_tokens = $8,
           errors_json = $9::jsonb
       WHERE id = $1`,
      [
        runId,
        JSON.stringify(payload.phrases),
        JSON.stringify(payload.counts),
        payload.fetchCapped,
        JSON.stringify(payload.providerRequests),
        payload.llmCalls,
        payload.llmInputTokens,
        payload.llmOutputTokens,
        JSON.stringify(payload.errors),
      ],
    );
  }

  async function finalizeRun(
    runId: string,
    payload: {
      status: Exclude<IngestStatus, 'running'>;
      phrases: readonly string[];
      counts: IngestCounts;
      fetchCapped: boolean;
      providerRequests: readonly ProviderRequestRecord[];
      llmCalls: number;
      llmInputTokens: number;
      llmOutputTokens: number;
      errors: readonly string[];
    },
  ): Promise<void> {
    await deps.pool.query(
      `UPDATE ingest_runs
       SET status = $2,
           phrases_json = $3::jsonb,
           counts_json = $4::jsonb,
           fetch_capped = $5,
           provider_requests_json = $6::jsonb,
           llm_calls = $7,
           llm_input_tokens = $8,
           llm_output_tokens = $9,
           errors_json = $10::jsonb,
           finished_at = now()
       WHERE id = $1`,
      [
        runId,
        payload.status,
        JSON.stringify(payload.phrases),
        JSON.stringify(payload.counts),
        payload.fetchCapped,
        JSON.stringify(payload.providerRequests),
        payload.llmCalls,
        payload.llmInputTokens,
        payload.llmOutputTokens,
        JSON.stringify(payload.errors),
      ],
    );
  }

  async function executeRun(runId: string, trigger: IngestTrigger): Promise<void> {
    const controller = new AbortController();
    const onShutdown = () => controller.abort();
    if (deps.shutdownSignal) {
      if (deps.shutdownSignal.aborted) {
        controller.abort();
      } else {
        deps.shutdownSignal.addEventListener('abort', onShutdown, { once: true });
      }
    }

    const counts = emptyCounts();
    let fetchCapped = false;
    let phrases: string[] = [];
    const providerRequests: ProviderRequestRecord[] = [];
    const errors: string[] = [];
    let suppressedErrors = 0;
    const recordError = (message: string) => {
      if (!pushCappedError(errors, message)) {
        suppressedErrors += 1;
      }
    };
    let llmCalls = 0;
    let llmInputTokens = 0;
    let llmOutputTokens = 0;
    let fatalAbort = false;
    let aborted = false;
    let abortErrorRecorded = false;
    const recordShutdownAbort = () => {
      aborted = true;
      if (!abortErrorRecorded) {
        abortErrorRecorded = true;
        recordError('Run interrupted during shutdown');
      }
    };

    try {
      if (trigger === 'manual') {
        const preferences = await deps.getPreferences(deps.pool);
        phrases = preferences.targetSearchPhrases
          .map((phrase) => phrase.trim())
          .filter((phrase) => phrase.length > 0);

        const maxFetchedPerRun = Math.max(1, deps.config.maxFetchedPerRun);
        const pageZeroLimits = allocatePageZeroLimits(phrases.length, maxFetchedPerRun);
        const phraseStates = phrases.map((phrase, index) => ({
          phrase,
          pageZeroLimit: pageZeroLimits[index] ?? 1,
          nextPage: 0,
          nextOffset: 0,
          exhausted: false,
        }));

        const maxPages = Math.max(1, deps.config.maxPagesPerPhrase);
        for (let pass = 0; pass < maxPages; pass += 1) {
          if (counts.fetched >= maxFetchedPerRun || fatalAbort || aborted) {
            break;
          }

          for (const state of phraseStates) {
            if (state.exhausted || state.nextPage !== pass) {
              continue;
            }
            if (counts.fetched >= maxFetchedPerRun) {
              break;
            }
            if (controller.signal.aborted) {
              recordShutdownAbort();
              break;
            }

            const remaining = maxFetchedPerRun - counts.fetched;
            const requestedLimit =
              pass === 0
                ? Math.min(state.pageZeroLimit, remaining)
                : Math.min(FREEHIRE_PAGE_SIZE, remaining);

            const callbackRecords: ProviderRequestRecord[] = [];
            try {
              const searchResult = await freehireClient.searchPhrase(
                {
                  phrase: state.phrase,
                  country: preferences.country,
                  sourceTypes: preferences.freehireSourceTypes,
                  openWithinDays: preferences.freehireOpenWithinDays,
                  countriesOnly: preferences.freehireCountriesOnly,
                  maxPagesPerPhrase: 1,
                  limit: requestedLimit,
                  page: pass,
                  offset: state.nextOffset,
                },
                {
                  signal: controller.signal,
                  onProviderRequest: (record) => {
                    callbackRecords.push(record);
                    providerRequests.push(record);
                  },
                },
              );

              // Fall back to returned records when a custom client omits onProviderRequest.
              const pageRecords =
                callbackRecords.length > 0 ? callbackRecords : searchResult.providerRequests;
              if (callbackRecords.length === 0 && searchResult.providerRequests.length > 0) {
                providerRequests.push(...searchResult.providerRequests);
              }
              const pageRecord = pageRecords[pageRecords.length - 1];
              const returned = pageRecord?.returned ?? searchResult.jobs.length;
              const total = pageRecord?.total ?? null;
              state.nextOffset += returned;
              state.nextPage += 1;
              if (returned < requestedLimit || (total !== null && state.nextOffset >= total)) {
                state.exhausted = true;
              }

              for (const item of searchResult.jobs) {
                if (counts.fetched >= maxFetchedPerRun) {
                  break;
                }
                counts.fetched += 1;
                if (isTitleExcluded(item.title, preferences.excludedTitleWords)) {
                  counts.droppedExcluded += 1;
                  continue;
                }
                const upserted = await deps.upsertDiscoveredJob(deps.pool, {
                  source: item.source,
                  upstreamSource: item.upstreamSource,
                  externalId: item.externalId,
                  canonicalUrl: item.canonicalUrl,
                  applyUrl: item.applyUrl,
                  title: item.title,
                  company: item.company,
                  location: item.location,
                  jdText: item.jdText,
                  postedAt: item.postedAt,
                  ingestRunId: runId,
                });
                if (upserted.created) {
                  counts.inserted += 1;
                } else {
                  counts.deduped += 1;
                }
              }
            } catch (error) {
              state.exhausted = true;
              if (error instanceof FreehireIgnoredParamsError) {
                fatalAbort = true;
                recordError(formatSafeError(deps.logger, error));
                break;
              }
              if (isAbortError(error) || controller.signal.aborted) {
                recordShutdownAbort();
                break;
              }
              recordError(formatSafeError(deps.logger, error));
            }
          }
        }

        fetchCapped = counts.fetched >= maxFetchedPerRun;

        await persistRunProgress(runId, {
          phrases,
          counts,
          fetchCapped,
          providerRequests,
          llmCalls,
          llmInputTokens,
          llmOutputTokens,
          errors: withTruncationSentinel(errors, suppressedErrors),
        });
      }

      const drainStatuses: readonly ScoringStatus[] =
        trigger === 'retry_failed' ? ['pending', 'failed'] : ['pending'];
      if (fatalAbort || aborted || controller.signal.aborted) {
        if (!fatalAbort && controller.signal.aborted) {
          recordShutdownAbort();
        }
        counts.deferredBacklog = await deps.countJobsByScoringStatus(deps.pool, drainStatuses);
      } else {
        const totalEligible = await deps.countJobsByScoringStatus(deps.pool, drainStatuses);
        const jobsToScore = await deps.listJobsForScoring(
          deps.pool,
          drainStatuses,
          deps.config.maxJobsScoredPerRun,
        );

        const batch = await deps.scoreBatch(jobsToScore, { signal: controller.signal });
        counts.scored = batch.scored;
        counts.failedScoring = batch.failedScoring;
        counts.deferredBacklog = Math.max(0, totalEligible - batch.scored - batch.failedScoring);
        llmCalls = batch.llmCalls;
        llmInputTokens = batch.llmInputTokens;
        llmOutputTokens = batch.llmOutputTokens;
        aborted = aborted || batch.aborted;
        for (const err of batch.errors) {
          recordError(deps.logger.redact(err));
        }
        suppressedErrors += batch.suppressedErrors;
        if (batch.breakerOpened) {
          deps.logger.warn('Ingestion run stopped scoring after circuit breaker opened', {
            runId,
          });
        }
      }
    } catch (error) {
      fatalAbort = true;
      recordError(formatSafeError(deps.logger, error));
      deps.logger.error('Ingestion run failed unexpectedly', { runId, error });
    } finally {
      deps.shutdownSignal?.removeEventListener('abort', onShutdown);
      const status = computeTerminalStatus({ counts, errors, fatalAbort, aborted });
      try {
        await finalizeRun(runId, {
          status,
          phrases,
          counts,
          fetchCapped,
          providerRequests,
          llmCalls,
          llmInputTokens,
          llmOutputTokens,
          errors: withTruncationSentinel(errors, suppressedErrors),
        });
      } catch (finalizeError) {
        deps.logger.error('Failed to finalize ingestion run row', {
          runId,
          error: finalizeError,
        });
      }
      activeRuns.delete(runId);
    }
  }

  async function startRun(trigger: IngestTrigger): Promise<{ runId: string }> {
    let runId: string;
    try {
      const inserted = await deps.pool.query<{ id: string }>(
        `INSERT INTO ingest_runs (trigger, status, phrases_json, counts_json)
         VALUES ($1, 'running', '[]'::jsonb, $2::jsonb)
         RETURNING id`,
        [trigger, JSON.stringify(emptyCounts())],
      );
      runId = inserted.rows[0]!.id;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new AppError(409, 'CONFLICT', 'An ingestion run is already active');
      }
      throw error;
    }

    const runPromise = executeRun(runId, trigger);
    activeRuns.set(runId, runPromise);
    return { runId };
  }

  async function listRuns(limit = 50): Promise<IngestRunDto[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const result = await deps.pool.query<IngestRunRow>(
      `SELECT id, trigger, status, phrases_json, counts_json, fetch_capped, provider_requests_json,
              llm_calls, llm_input_tokens, llm_output_tokens, errors_json, started_at, finished_at
       FROM ingest_runs
       ORDER BY started_at DESC, id DESC
       LIMIT $1`,
      [safeLimit],
    );
    return result.rows.map(mapRunRow);
  }

  async function getRunById(runId: string): Promise<IngestRunDto | null> {
    const result = await deps.pool.query<IngestRunRow>(
      `SELECT id, trigger, status, phrases_json, counts_json, fetch_capped, provider_requests_json,
              llm_calls, llm_input_tokens, llm_output_tokens, errors_json, started_at, finished_at
       FROM ingest_runs
       WHERE id = $1`,
      [runId],
    );
    const row = result.rows[0];
    return row ? mapRunRow(row) : null;
  }

  async function waitForRun(runId: string): Promise<void> {
    const promise = activeRuns.get(runId);
    if (promise) {
      await promise;
    }
  }

  async function waitForAll(): Promise<void> {
    await Promise.all([...activeRuns.values()]);
  }

  return {
    startRun,
    listRuns,
    getRunById,
    waitForRun,
    waitForAll,
  };
}
