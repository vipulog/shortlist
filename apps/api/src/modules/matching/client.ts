import {
  PROMPT_VERSION,
  deriveRubricLabel,
  llmMatchParsedSchema,
  llmMatchWireSchema,
  type RubricLabel,
} from '@shortlist/contracts';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import type { Logger } from '../../core/index.js';
import type { BuiltMatchPrompt } from './prompt.js';

export const DEFAULT_LLM_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_COMPLETION_TOKENS = 4096;
export const RETRY_DELAYS_MS = [1000, 3000] as const;
export const CIRCUIT_BREAKER_THRESHOLD = 5;

export type LlmFailureKind =
  'auth_or_quota' | 'server_or_network' | 'bad_output' | 'bad_request' | 'aborted';

export class LlmCallError extends Error {
  readonly kind: LlmFailureKind;
  readonly status: number | undefined;

  constructor(kind: LlmFailureKind, message: string, status?: number) {
    super(message);
    this.name = 'LlmCallError';
    this.kind = kind;
    this.status = status;
  }
}

export class CircuitBreaker {
  private opened = false;
  private openReason: string | null = null;
  private consecutiveServerFailures = 0;

  constructor(private readonly threshold: number = CIRCUIT_BREAKER_THRESHOLD) {}

  get isOpen(): boolean {
    return this.opened;
  }

  get reason(): string | null {
    return this.openReason;
  }

  get consecutiveFailures(): number {
    return this.consecutiveServerFailures;
  }

  recordSuccess(): void {
    this.consecutiveServerFailures = 0;
  }

  recordFailure(kind: LlmFailureKind): boolean {
    if (kind === 'auth_or_quota') {
      this.opened = true;
      this.openReason = 'auth_or_quota';
      return true;
    }
    if (kind === 'server_or_network') {
      this.consecutiveServerFailures += 1;
      if (this.consecutiveServerFailures >= this.threshold) {
        this.opened = true;
        this.openReason = 'consecutive_server_errors';
        return true;
      }
    }
    return this.opened;
  }
}

export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new LlmCallError('aborted', 'LLM scoring aborted'));
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new LlmCallError('aborted', 'LLM scoring aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export type ScoreJobResult = {
  resumeSetHash: string;
  modelId: string;
  promptVersion: string;
  score: number;
  rubricLabel: RubricLabel;
  recommendedResumeId: string | null;
  recommendedResumeLabel: string | null;
  reasoning: string;
  minYearsExp: number | null;
  riskNotes: string[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
};

export type LlmClient = {
  readonly model: string;
  scorePrompt(
    prompt: BuiltMatchPrompt,
    options?: { signal?: AbortSignal },
  ): Promise<ScoreJobResult>;
};

export type CreateLlmClientOptions = {
  baseUrl: string;
  apiKey: string;
  model: string;
  logger: Logger;
  timeoutMs?: number;
  maxCompletionTokens?: number;
  sleep?: SleepFn;
  now?: () => number;
};

const QUOTA_ERROR_PATTERN =
  /insufficient_quota|quota_exceeded|billing_hard_limit|exceeded your current quota/i;

function readErrorMeta(error: unknown): {
  status: number | undefined;
  code: string;
  message: string;
  name: string;
} {
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const status = typeof record['status'] === 'number' ? record['status'] : undefined;
    const code = typeof record['code'] === 'string' ? record['code'] : '';
    const message =
      error instanceof Error
        ? error.message
        : typeof record['message'] === 'string'
          ? record['message']
          : String(error);
    const name = error instanceof Error ? error.name : '';
    return { status, code, message, name };
  }
  return { status: undefined, code: '', message: String(error), name: '' };
}

function classifyError(error: unknown, signal?: AbortSignal): LlmFailureKind {
  if (error instanceof LlmCallError) {
    return error.kind;
  }
  if (signal?.aborted) {
    return 'aborted';
  }
  const { status, code, message, name } = readErrorMeta(error);
  if (name === 'APIUserAbortError' || name === 'AbortError') {
    return 'aborted';
  }
  if (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    status === 404 ||
    QUOTA_ERROR_PATTERN.test(code) ||
    QUOTA_ERROR_PATTERN.test(message)
  ) {
    return 'auth_or_quota';
  }
  if (status === 400) {
    return 'bad_request';
  }
  return 'server_or_network';
}

function isRetryableTransient(error: unknown, kind: LlmFailureKind): boolean {
  if (kind !== 'server_or_network') {
    return false;
  }
  const { status } = readErrorMeta(error);
  return status === 429 || status === 503;
}

export function createLlmClient(options: CreateLlmClientOptions): LlmClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const maxCompletionTokens = options.maxCompletionTokens ?? DEFAULT_MAX_COMPLETION_TOKENS;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? (() => Date.now());
  const sdk = new OpenAI({
    baseURL: options.baseUrl,
    apiKey: options.apiKey,
    maxRetries: 0,
    timeout: timeoutMs,
  });

  const responseFormat = zodResponseFormat(llmMatchWireSchema, 'job_match');

  async function scorePrompt(
    prompt: BuiltMatchPrompt,
    callOptions?: { signal?: AbortSignal },
  ): Promise<ScoreJobResult> {
    const startedAt = now();
    let attempt = 0;

    for (;;) {
      if (callOptions?.signal?.aborted) {
        throw new LlmCallError('aborted', 'LLM scoring aborted');
      }

      try {
        const requestOptions = callOptions?.signal
          ? { timeout: timeoutMs, signal: callOptions.signal }
          : { timeout: timeoutMs };

        // Deliberately omit `tools` so providers never see an empty tools array.
        const completion = await sdk.chat.completions.create(
          {
            model: options.model,
            messages: prompt.messages,
            response_format: responseFormat,
            max_completion_tokens: maxCompletionTokens,
          },
          requestOptions,
        );

        const message = completion.choices[0]?.message;
        if (!message) {
          throw new LlmCallError('bad_output', 'LLM returned no completion choices');
        }
        if (typeof message.refusal === 'string' && message.refusal.length > 0) {
          throw new LlmCallError(
            'bad_output',
            options.logger.redact(`LLM refused request: ${message.refusal}`),
          );
        }
        if (typeof message.content !== 'string' || message.content.trim().length === 0) {
          throw new LlmCallError('bad_output', 'LLM returned empty content');
        }

        let rawJson: unknown;
        try {
          rawJson = JSON.parse(message.content);
        } catch {
          throw new LlmCallError('bad_output', 'LLM returned invalid JSON');
        }

        const parsed = llmMatchParsedSchema.safeParse(rawJson);
        if (!parsed.success) {
          throw new LlmCallError('bad_output', 'LLM response failed schema validation');
        }

        let recommendedResumeId: string | null = null;
        let recommendedResumeLabel: string | null = null;
        if (parsed.data.recommendedResumeId !== null) {
          const matched = prompt.aliasToResume.get(parsed.data.recommendedResumeId);
          if (matched) {
            recommendedResumeId = matched.id;
            recommendedResumeLabel = matched.label;
          } else {
            options.logger.warn('LLM returned unknown recommendedResumeId; mapping to null', {
              recommendedResumeId: parsed.data.recommendedResumeId,
            });
          }
        }

        const latencyMs = Math.max(0, Math.round(now() - startedAt));
        return {
          resumeSetHash: prompt.resumeSetHash,
          modelId: options.model,
          promptVersion: PROMPT_VERSION,
          score: parsed.data.score,
          rubricLabel: deriveRubricLabel(parsed.data.score),
          recommendedResumeId,
          recommendedResumeLabel,
          reasoning: parsed.data.reasoning,
          minYearsExp: parsed.data.minYearsExp,
          riskNotes: parsed.data.riskNotes,
          inputTokens: Math.max(0, completion.usage?.prompt_tokens ?? 0),
          outputTokens: Math.max(0, completion.usage?.completion_tokens ?? 0),
          latencyMs,
        };
      } catch (error) {
        if (error instanceof LlmCallError) {
          throw error;
        }
        const kind = classifyError(error, callOptions?.signal);
        const meta = readErrorMeta(error);
        const retryDelay = RETRY_DELAYS_MS[attempt];
        if (isRetryableTransient(error, kind) && retryDelay !== undefined) {
          attempt += 1;
          await sleep(retryDelay, callOptions?.signal);
          continue;
        }
        const safeMessage = options.logger.redact(meta.message).slice(0, 400);
        throw new LlmCallError(kind, safeMessage, meta.status);
      }
    }
  }

  return {
    model: options.model,
    scorePrompt,
  };
}
