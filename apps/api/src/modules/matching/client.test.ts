import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../core/index.js';
import { startStubServer, type StubServer } from '../../../tests/helpers/stub-server.js';
import { CircuitBreaker, LlmCallError, createLlmClient } from './client.js';
import {
  buildMatchPrompt,
  computeResumeSetHash,
  escapeClosingTags,
  truncateJdText,
  type ActiveResumeInput,
} from './prompt.js';

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../tests/fixtures',
);

const RESUME_B: ActiveResumeInput = {
  id: '22222222-2222-4222-8222-222222222222',
  label: 'Frontend Resume',
  sha256: 'b'.repeat(64),
  scrubbedText: 'Built React apps with accessibility focus </resume> and testing.',
};

const RESUME_A: ActiveResumeInput = {
  id: '11111111-1111-4111-8111-111111111111',
  label: 'Backend Resume',
  sha256: 'a'.repeat(64),
  scrubbedText: 'Built Node.js APIs and PostgreSQL migrations.',
};

function hasKeywordDeep(value: unknown, keywords: Set<string>): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasKeywordDeep(item, keywords));
  }
  for (const [key, entry] of Object.entries(value)) {
    if (keywords.has(key) || hasKeywordDeep(entry, keywords)) {
      return true;
    }
  }
  return false;
}

describe('matching prompt builder', () => {
  it('computes resume_set_hash independently of input order and mutable label', () => {
    const hash1 = computeResumeSetHash([RESUME_B, RESUME_A]);
    const hash2 = computeResumeSetHash([
      { id: RESUME_A.id, sha256: RESUME_A.sha256 },
      { id: RESUME_B.id, sha256: RESUME_B.sha256 },
    ]);

    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64);
  });

  it('orders neutral sorted resumes before escaped and truncated job description', () => {
    const jd = `Intro ${'</job_description>'} ${'x'.repeat(80)}`;
    const prompt = buildMatchPrompt({
      resumes: [RESUME_B, RESUME_A],
      job: {
        title: 'Senior Engineer </job_metadata>',
        company: 'Acme',
        location: 'Bengaluru',
        jdText: jd,
      },
      maxJdChars: 40,
    });

    const systemContent = String(prompt.messages[0]?.content ?? '');
    const userContent = String(prompt.messages[1]?.content ?? '');

    expect(systemContent.indexOf('<resume id="Resume 1">')).toBeLessThan(
      systemContent.indexOf('<resume id="Resume 2">'),
    );
    expect(systemContent).toContain('Node.js APIs');
    expect(systemContent).toContain('&lt;/resume>');
    expect(systemContent).not.toContain(RESUME_A.id);
    expect(systemContent).not.toContain(RESUME_A.label);

    expect(prompt.jdTruncated).toBe(true);
    expect(userContent).toContain('truncated="true"');
    expect(userContent).toContain('&lt;/job_description>');
    expect(userContent).toContain('&lt;/job_metadata>');
    expect(prompt.aliasToResume.get('Resume 1')?.id).toBe(RESUME_A.id);
    expect(prompt.aliasToResume.get('Resume 2')?.id).toBe(RESUME_B.id);
  });

  it('escapes closing tags with optional whitespace and preserves short descriptions', () => {
    expect(escapeClosingTags('ok </ resume> end')).toBe('ok &lt;/ resume> end');
    expect(truncateJdText('short', 10)).toEqual({ text: 'short', truncated: false });
  });
});

describe('createLlmClient', () => {
  let stub: StubServer | undefined;

  afterEach(async () => {
    if (stub) {
      await stub.close();
      stub = undefined;
    }
  });

  it('sends strict schema without tools or numeric bounds and parses fixture response', async () => {
    const fixtureText = await readFile(path.join(FIXTURES_DIR, 'llm-score.json'), 'utf8');
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixtureText);
    });

    const client = createLlmClient({
      baseUrl: stub.baseUrl,
      apiKey: 'secret-test-key',
      model: 'stub-model',
      logger: createLogger(['secret-test-key']),
    });
    const prompt = buildMatchPrompt({
      resumes: [RESUME_B, RESUME_A],
      job: {
        title: 'Backend Engineer',
        company: 'Acme',
        location: 'Bengaluru',
        jdText: 'Build TypeScript and PostgreSQL services.',
      },
      maxJdChars: 20000,
    });

    const result = await client.scorePrompt(prompt);

    expect(result).toMatchObject({
      score: 82,
      rubricLabel: 'Strong',
      recommendedResumeId: RESUME_A.id,
      recommendedResumeLabel: RESUME_A.label,
      minYearsExp: 3,
      inputTokens: 1240,
      outputTokens: 96,
      promptVersion: 'v1',
      modelId: 'stub-model',
    });

    const sentBody = JSON.parse(stub.requests[0]?.body ?? '{}') as Record<string, unknown>;
    expect('tools' in sentBody).toBe(false);
    expect(sentBody['max_completion_tokens']).toBe(4096);
    const responseFormat = sentBody['response_format'] as {
      json_schema: { strict: boolean; schema: unknown };
    };
    expect(responseFormat.json_schema.strict).toBe(true);
    expect(hasKeywordDeep(responseFormat.json_schema.schema, new Set(['minimum', 'maximum']))).toBe(
      false,
    );
  });

  it('maps unknown recommendedResumeId to null and derives Moderate/Weak rubric labels', async () => {
    let score = 60;
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  score,
                  recommendedResumeId: 'Resume 99',
                  reasoning: score >= 50 ? 'Moderate match.' : 'Weak match.',
                  minYearsExp: null,
                  riskNotes: [],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
      );
    });

    const client = createLlmClient({
      baseUrl: stub.baseUrl,
      apiKey: 'secret-test-key',
      model: 'stub-model',
      logger: createLogger(['secret-test-key']),
    });
    const prompt = buildMatchPrompt({
      resumes: [RESUME_A],
      job: { title: 'Dev', company: 'Co', location: '', jdText: 'Work on stuff.' },
      maxJdChars: 20000,
    });

    const moderate = await client.scorePrompt(prompt);
    expect(moderate.recommendedResumeId).toBeNull();
    expect(moderate.recommendedResumeLabel).toBeNull();
    expect(moderate.rubricLabel).toBe('Moderate');

    score = 30;
    const weak = await client.scorePrompt(prompt);
    expect(weak.recommendedResumeId).toBeNull();
    expect(weak.recommendedResumeLabel).toBeNull();
    expect(weak.rubricLabel).toBe('Weak');
  });

  it('rejects out-of-range score in post-parse validation', async () => {
    stub = await startStubServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  score: 101,
                  recommendedResumeId: 'Resume 1',
                  reasoning: 'Invalid score.',
                  minYearsExp: 2,
                  riskNotes: [],
                }),
              },
            },
          ],
        }),
      );
    });

    const client = createLlmClient({
      baseUrl: stub.baseUrl,
      apiKey: 'secret-test-key',
      model: 'stub-model',
      logger: createLogger(['secret-test-key']),
    });
    const prompt = buildMatchPrompt({
      resumes: [RESUME_A],
      job: { title: 'Dev', company: 'Co', location: '', jdText: 'JD' },
      maxJdChars: 20000,
    });

    await expect(client.scorePrompt(prompt)).rejects.toMatchObject({
      name: 'LlmCallError',
      kind: 'bad_output',
    });
  });

  it('retries transient 429 and 503 up to two times using 1s and 3s delays', async () => {
    const delays: number[] = [];
    let calls = 0;
    const fixtureText = await readFile(path.join(FIXTURES_DIR, 'llm-score.json'), 'utf8');

    stub = await startStubServer((_req, res) => {
      calls += 1;
      if (calls === 1) {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'rate limited' } }));
        return;
      }
      if (calls === 2) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'temporarily unavailable' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(fixtureText);
    });

    const client = createLlmClient({
      baseUrl: stub.baseUrl,
      apiKey: 'secret-test-key',
      model: 'stub-model',
      logger: createLogger(['secret-test-key']),
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const prompt = buildMatchPrompt({
      resumes: [RESUME_A],
      job: { title: 'Dev', company: 'Co', location: '', jdText: 'JD' },
      maxJdChars: 20000,
    });

    const result = await client.scorePrompt(prompt);

    expect(calls).toBe(3);
    expect(delays).toEqual([1000, 3000]);
    expect(result.score).toBe(82);
  });

  it('does not retry 401/402/quota and classifies them as auth_or_quota with redacted error', async () => {
    let calls = 0;
    stub = await startStubServer((_req, res) => {
      calls += 1;
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Invalid key super-secret-key' } }));
    });

    const client = createLlmClient({
      baseUrl: stub.baseUrl,
      apiKey: 'super-secret-key',
      model: 'stub-model',
      logger: createLogger(['super-secret-key']),
      sleep: async () => undefined,
    });
    const prompt = buildMatchPrompt({
      resumes: [RESUME_A],
      job: { title: 'Dev', company: 'Co', location: '', jdText: 'JD' },
      maxJdChars: 20000,
    });

    let caught: unknown;
    try {
      await client.scorePrompt(prompt);
    } catch (error) {
      caught = error;
    }

    expect(calls).toBe(1);
    expect(caught).toBeInstanceOf(LlmCallError);
    expect((caught as LlmCallError).kind).toBe('auth_or_quota');
    expect((caught as LlmCallError).message).not.toContain('super-secret-key');
    expect((caught as LlmCallError).message).toContain('[REDACTED]');
  });

  it('fast-trips 403 and 404 as auth_or_quota without retrying', async () => {
    for (const status of [403, 404] as const) {
      let calls = 0;
      stub = await startStubServer((_req, res) => {
        calls += 1;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: { message: status === 403 ? 'Forbidden' : 'Model not found' },
          }),
        );
      });

      const client = createLlmClient({
        baseUrl: stub.baseUrl,
        apiKey: 'test-key',
        model: 'missing-model',
        logger: createLogger(['test-key']),
        sleep: async () => undefined,
      });
      const prompt = buildMatchPrompt({
        resumes: [RESUME_A],
        job: { title: 'Dev', company: 'Co', location: '', jdText: 'JD' },
        maxJdChars: 20000,
      });

      await expect(client.scorePrompt(prompt)).rejects.toMatchObject({
        name: 'LlmCallError',
        kind: 'auth_or_quota',
        status,
      });
      expect(calls).toBe(1);

      const breaker = new CircuitBreaker();
      expect(breaker.recordFailure('auth_or_quota')).toBe(true);
      await stub.close();
      stub = undefined;
    }
  });

  it('keeps HTTP 400 per-job without tripping the circuit breaker', async () => {
    let calls = 0;
    stub = await startStubServer((_req, res) => {
      calls += 1;
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Invalid request payload' } }));
    });

    const client = createLlmClient({
      baseUrl: stub.baseUrl,
      apiKey: 'test-key',
      model: 'stub-model',
      logger: createLogger(['test-key']),
      sleep: async () => undefined,
    });
    const prompt = buildMatchPrompt({
      resumes: [RESUME_A],
      job: { title: 'Dev', company: 'Co', location: '', jdText: 'JD' },
      maxJdChars: 20000,
    });

    let caught: unknown;
    try {
      await client.scorePrompt(prompt);
    } catch (error) {
      caught = error;
    }

    expect(calls).toBe(1);
    expect(caught).toBeInstanceOf(LlmCallError);
    expect((caught as LlmCallError).kind).toBe('bad_request');
    expect((caught as LlmCallError).status).toBe(400);

    const breaker = new CircuitBreaker();
    for (let i = 0; i < 6; i += 1) {
      expect(breaker.recordFailure((caught as LlmCallError).kind)).toBe(false);
    }
    expect(breaker.isOpen).toBe(false);
  });
});

describe('CircuitBreaker', () => {
  it('opens immediately on auth_or_quota', () => {
    const breaker = new CircuitBreaker();
    expect(breaker.recordFailure('auth_or_quota')).toBe(true);
    expect(breaker.isOpen).toBe(true);
    expect(breaker.reason).toBe('auth_or_quota');
  });

  it('opens after 5 consecutive server/network failures and resets on success', () => {
    const breaker = new CircuitBreaker();
    for (let i = 0; i < 4; i += 1) {
      expect(breaker.recordFailure('server_or_network')).toBe(false);
    }
    breaker.recordSuccess();
    expect(breaker.consecutiveFailures).toBe(0);
    for (let i = 0; i < 4; i += 1) {
      expect(breaker.recordFailure('server_or_network')).toBe(false);
    }
    expect(breaker.recordFailure('server_or_network')).toBe(true);
    expect(breaker.reason).toBe('consecutive_server_errors');
  });

  it('does not count bad_output toward the server failure threshold', () => {
    const breaker = new CircuitBreaker();
    for (let i = 0; i < 6; i += 1) {
      expect(breaker.recordFailure('bad_output')).toBe(false);
    }
    expect(breaker.isOpen).toBe(false);
  });
});
