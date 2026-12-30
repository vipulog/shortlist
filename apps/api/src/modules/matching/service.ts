import {
  PROMPT_VERSION,
  type JobScoreDto,
  type JobSource,
  type RubricLabel,
  type ScoringStatus,
} from '@shortlist/contracts';
import pLimit from 'p-limit';
import type pg from 'pg';
import { AppError, type AppConfig, type Logger } from '../../core/index.js';
import {
  CircuitBreaker,
  LlmCallError,
  createLlmClient,
  type LlmClient,
  type SleepFn,
} from './client.js';
import {
  buildMatchPrompt,
  computeResumeSetHash as defaultComputeResumeSetHash,
  type ActiveResumeInput,
} from './prompt.js';

export const MAX_RUN_ERRORS = 50;
export const MAX_ERROR_EXCERPT_CHARS = 400;
export const PAUSED_CIRCUIT_OPEN = 'paused_circuit_open';

export type ScoringContext = {
  resumeSetHash: string;
  modelId: string;
  promptVersion: string;
};

export type JobForScoring = {
  id: string;
  source: JobSource;
  title: string;
  company: string;
  location: string;
  jdText: string;
  scoringStatus: ScoringStatus;
  scoringError: string | null;
  postedAt: string | null;
  discoveredAt: string;
};

export type RecordJobScoreInput = {
  jobId: string;
  resumeSetHash: string;
  modelId: string;
  promptVersion: string;
  score: number;
  rubricLabel: RubricLabel;
  recommendedResumeId: string | null;
  recommendedResumeLabel: string | null;
  reasoning: string;
  minYearsExp: number | null;
  riskNotes: readonly string[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
};

export type BatchScoreResult = {
  scored: number;
  failedScoring: number;
  llmCalls: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  errors: string[];
  suppressedErrors: number;
  breakerOpened: boolean;
  aborted: boolean;
  skippedReason: 'llm_unconfigured' | 'no_resumes' | null;
};

export type MatchingServiceDeps = {
  pool: pg.Pool;
  config: AppConfig;
  logger: Logger;
  getActiveResumes: (pool: pg.Pool) => Promise<ActiveResumeInput[]>;
  getJobForScoring: (pool: pg.Pool, jobId: string) => Promise<JobForScoring | null>;
  recordJobScore: (pool: pg.Pool, input: RecordJobScoreInput) => Promise<JobScoreDto>;
  markJobScoringFailed: (pool: pg.Pool, jobId: string, errorMessage: string) => Promise<void>;
  setJobsScoringError: (
    pool: pg.Pool,
    jobIds: readonly string[],
    scoringError: string | null,
  ) => Promise<void>;
  computeResumeSetHash?: (
    resumes: ReadonlyArray<Pick<ActiveResumeInput, 'id' | 'sha256'>>,
  ) => string;
  llmClient?: LlmClient;
  sleep?: SleepFn;
  now?: () => number;
};

export type MatchingService = {
  getScoringContext(): Promise<ScoringContext | null>;
  rescoreJobManual(jobId: string): Promise<JobScoreDto>;
  scoreJobIfIdle(jobId: string): Promise<JobScoreDto | null>;
  scoreBatch(
    jobs: readonly JobForScoring[],
    options?: { signal?: AbortSignal },
  ): Promise<BatchScoreResult>;
};

export function isScoreStale(
  latestScore: Pick<JobScoreDto, 'resumeSetHash' | 'modelId' | 'promptVersion'> | null,
  activeContext: ScoringContext | null,
): boolean {
  if (!latestScore || !activeContext) {
    return false;
  }
  return (
    latestScore.resumeSetHash !== activeContext.resumeSetHash ||
    latestScore.modelId !== activeContext.modelId ||
    latestScore.promptVersion !== activeContext.promptVersion
  );
}

function formatSafeError(logger: Logger, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return logger.redact(raw).slice(0, MAX_ERROR_EXCERPT_CHARS);
}

function mapLlmErrorToHttpStatus(error: unknown): number {
  if (error instanceof LlmCallError) {
    if (error.kind === 'bad_output' || error.kind === 'bad_request' || error.status === 502) {
      return 502;
    }
  }
  return 503;
}

function pushCappedError(errors: string[], message: string): boolean {
  if (errors.length < MAX_RUN_ERRORS) {
    errors.push(message.slice(0, MAX_ERROR_EXCERPT_CHARS));
    return true;
  }
  return false;
}

export function createMatchingService(deps: MatchingServiceDeps): MatchingService {
  const limit = pLimit(deps.config.llmConcurrency);
  const hashResumes = deps.computeResumeSetHash ?? defaultComputeResumeSetHash;

  const llmClient: LlmClient | null =
    deps.llmClient ??
    (deps.config.llmConfigured &&
    deps.config.llmBaseUrl &&
    deps.config.llmApiKey &&
    deps.config.llmModel
      ? createLlmClient({
          baseUrl: deps.config.llmBaseUrl,
          apiKey: deps.config.llmApiKey,
          model: deps.config.llmModel,
          logger: deps.logger,
          ...(deps.sleep ? { sleep: deps.sleep } : {}),
          ...(deps.now ? { now: deps.now } : {}),
        })
      : null);

  async function hasActiveIngestRun(): Promise<boolean> {
    const result = await deps.pool.query(
      `SELECT 1 FROM ingest_runs WHERE status = 'running' LIMIT 1`,
    );
    return (result.rowCount ?? 0) > 0;
  }

  async function getScoringContext(): Promise<ScoringContext | null> {
    const modelId = llmClient?.model ?? deps.config.llmModel;
    if (!llmClient || !modelId) {
      return null;
    }
    const resumes = await deps.getActiveResumes(deps.pool);
    if (resumes.length === 0) {
      return null;
    }
    return {
      resumeSetHash: hashResumes(resumes),
      modelId,
      promptVersion: PROMPT_VERSION,
    };
  }

  async function executeSingleScore(
    client: LlmClient,
    resumes: readonly ActiveResumeInput[],
    job: JobForScoring,
    signal?: AbortSignal,
  ): Promise<JobScoreDto> {
    const prompt = buildMatchPrompt({
      resumes,
      job: {
        title: job.title,
        company: job.company,
        location: job.location,
        jdText: job.jdText,
      },
      maxJdChars: deps.config.maxJdCharsForLlm,
    });
    const callOptions = signal ? { signal } : undefined;
    const result = await client.scorePrompt(prompt, callOptions);
    return deps.recordJobScore(deps.pool, {
      jobId: job.id,
      resumeSetHash: result.resumeSetHash,
      modelId: result.modelId,
      promptVersion: result.promptVersion,
      score: result.score,
      rubricLabel: result.rubricLabel,
      recommendedResumeId: result.recommendedResumeId,
      recommendedResumeLabel: result.recommendedResumeLabel,
      reasoning: result.reasoning,
      minYearsExp: result.minYearsExp,
      riskNotes: result.riskNotes,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      latencyMs: result.latencyMs,
    });
  }

  async function rescoreJobManual(jobId: string): Promise<JobScoreDto> {
    const job = await deps.getJobForScoring(deps.pool, jobId);
    if (!job) {
      throw new AppError(404, 'NOT_FOUND', 'Job not found');
    }
    if (await hasActiveIngestRun()) {
      throw new AppError(409, 'CONFLICT', 'Cannot re-score while an ingestion run is active');
    }
    if (!llmClient) {
      throw new AppError(503, 'LLM_UNAVAILABLE', 'LLM scoring is not configured');
    }
    const resumes = await deps.getActiveResumes(deps.pool);
    if (resumes.length === 0) {
      throw new AppError(409, 'CONFLICT', 'Upload at least one resume before scoring');
    }

    try {
      return await limit(() => executeSingleScore(llmClient, resumes, job));
    } catch (error) {
      const safeMessage = formatSafeError(deps.logger, error);
      // Preserve scoring_status = 'scored' if the job already had a completed score.
      if (job.scoringStatus !== 'scored') {
        await deps.markJobScoringFailed(deps.pool, job.id, safeMessage);
      }
      throw new AppError(mapLlmErrorToHttpStatus(error), 'LLM_UNAVAILABLE', safeMessage);
    }
  }

  async function scoreJobIfIdle(jobId: string): Promise<JobScoreDto | null> {
    if (!llmClient) {
      return null;
    }
    if (await hasActiveIngestRun()) {
      return null;
    }
    const resumes = await deps.getActiveResumes(deps.pool);
    if (resumes.length === 0) {
      return null;
    }
    const job = await deps.getJobForScoring(deps.pool, jobId);
    if (!job) {
      return null;
    }

    try {
      return await limit(() => executeSingleScore(llmClient, resumes, job));
    } catch (error) {
      const safeMessage = formatSafeError(deps.logger, error);
      if (job.scoringStatus !== 'scored') {
        await deps.markJobScoringFailed(deps.pool, job.id, safeMessage);
      }
      deps.logger.warn('Inline manual job scoring failed; job retained', {
        jobId: job.id,
        error: safeMessage,
      });
      return null;
    }
  }

  async function scoreBatch(
    jobs: readonly JobForScoring[],
    options?: { signal?: AbortSignal },
  ): Promise<BatchScoreResult> {
    const result: BatchScoreResult = {
      scored: 0,
      failedScoring: 0,
      llmCalls: 0,
      llmInputTokens: 0,
      llmOutputTokens: 0,
      errors: [],
      suppressedErrors: 0,
      breakerOpened: false,
      aborted: false,
      skippedReason: null,
    };
    const recordError = (message: string) => {
      if (!pushCappedError(result.errors, message)) {
        result.suppressedErrors += 1;
      }
    };
    let abortErrorRecorded = false;
    const recordAbort = () => {
      result.aborted = true;
      if (!abortErrorRecorded) {
        abortErrorRecorded = true;
        recordError('Scoring interrupted during shutdown');
      }
    };

    if (jobs.length === 0) {
      return result;
    }
    if (!llmClient) {
      result.skippedReason = 'llm_unconfigured';
      recordError('LLM scoring skipped: LLM is not configured');
      return result;
    }
    const resumes = await deps.getActiveResumes(deps.pool);
    if (resumes.length === 0) {
      result.skippedReason = 'no_resumes';
      recordError('LLM scoring skipped: no active resumes uploaded');
      return result;
    }

    const breaker = new CircuitBreaker();
    const pausedJobIds: string[] = [];

    const tasks = jobs.map((job) =>
      limit(async () => {
        if (options?.signal?.aborted) {
          recordAbort();
          return;
        }
        if (breaker.isOpen) {
          pausedJobIds.push(job.id);
          return;
        }

        result.llmCalls += 1;
        try {
          const scoreDto = await executeSingleScore(llmClient, resumes, job, options?.signal);
          breaker.recordSuccess();
          result.scored += 1;
          result.llmInputTokens += scoreDto.inputTokens;
          result.llmOutputTokens += scoreDto.outputTokens;
        } catch (error) {
          if (error instanceof LlmCallError && error.kind === 'aborted') {
            recordAbort();
            return;
          }
          const safeMessage = formatSafeError(deps.logger, error);
          const failureKind =
            error instanceof LlmCallError ? error.kind : ('server_or_network' as const);
          const openedNow = !breaker.isOpen && breaker.recordFailure(failureKind);
          if (openedNow) {
            result.breakerOpened = true;
            recordError(
              `LLM circuit breaker opened (${breaker.reason ?? failureKind}): ${safeMessage}`,
            );
          }

          if (failureKind === 'auth_or_quota') {
            pausedJobIds.push(job.id);
            if (!openedNow) {
              recordError(`LLM auth/quota error: ${safeMessage}`);
            }
            return;
          }

          result.failedScoring += 1;
          recordError(`Job ${job.id} scoring failed: ${safeMessage}`);
          if (job.scoringStatus !== 'scored') {
            await deps.markJobScoringFailed(deps.pool, job.id, safeMessage);
          }
        }
      }),
    );

    await Promise.all(tasks);

    if (pausedJobIds.length > 0) {
      await deps.setJobsScoringError(deps.pool, pausedJobIds, PAUSED_CIRCUIT_OPEN);
    }

    return result;
  }

  return {
    getScoringContext,
    rescoreJobManual,
    scoreJobIfIdle,
    scoreBatch,
  };
}
