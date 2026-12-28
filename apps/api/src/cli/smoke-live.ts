import { createLogger } from '../core/index.js';
import { createFreehireClient } from '../modules/ingestion/index.js';
import { buildMatchPrompt, createLlmClient } from '../modules/matching/index.js';

function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

function readRequiredLlmEnv(): { baseUrl: string; apiKey: string; model: string } {
  const missing: string[] = [];
  const baseUrl = readEnv('LLM_BASE_URL');
  const apiKey = readEnv('LLM_API_KEY');
  const model = readEnv('LLM_MODEL');

  if (!baseUrl) missing.push('LLM_BASE_URL');
  if (!apiKey) missing.push('LLM_API_KEY');
  if (!model) missing.push('LLM_MODEL');

  if (missing.length > 0 || !baseUrl || !apiKey || !model) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return { baseUrl, apiKey, model };
}

async function main(): Promise<void> {
  const llmEnv = readRequiredLlmEnv();
  const freehireBaseUrl = readEnv('FREEHIRE_BASE_URL') ?? 'https://freehire.me/api/v1';
  const freehireHealthUrl = readEnv('FREEHIRE_HEALTH_URL') ?? 'https://freehire.me/health';
  const freehireUserAgent = readEnv('FREEHIRE_USER_AGENT') ?? 'shortlist/0.1';
  const maxJdChars = Math.max(500, Number(readEnv('MAX_JD_CHARS_FOR_LLM') ?? '20000') || 20000);
  const logger = createLogger([llmEnv.apiKey]);

  const healthRes = await fetch(freehireHealthUrl, {
    headers: { 'User-Agent': freehireUserAgent },
    signal: AbortSignal.timeout(15_000),
  });
  if (!healthRes.ok) {
    throw new Error(`freehire health check failed with HTTP ${healthRes.status}`);
  }

  const freehire = createFreehireClient({
    baseUrl: freehireBaseUrl,
    userAgent: freehireUserAgent,
  });
  const search = await freehire.searchPhrase({
    phrase: 'software engineer',
    country: 'in',
    sourceTypes: ['ats', 'company'],
    openWithinDays: 14,
    countriesOnly: false,
    maxPagesPerPhrase: 1,
  });

  const sampleJob = search.jobs[0];
  if (!sampleJob) {
    throw new Error('freehire search returned zero jobs for smoke probe');
  }

  const llm = createLlmClient({
    baseUrl: llmEnv.baseUrl,
    apiKey: llmEnv.apiKey,
    model: llmEnv.model,
    logger,
  });

  const prompt = buildMatchPrompt({
    resumes: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        label: 'Synthetic Backend Sample',
        sha256: '0'.repeat(64),
        scrubbedText:
          'Backend engineer experienced with TypeScript, Node.js, PostgreSQL, REST APIs, and automated testing.',
      },
    ],
    job: {
      title: sampleJob.title,
      company: sampleJob.company,
      location: sampleJob.location,
      jdText: sampleJob.jdText,
    },
    maxJdChars,
  });

  const scored = await llm.scorePrompt(prompt);

  const summary = {
    freehire: {
      healthStatus: healthRes.status,
      fetched: search.jobs.length,
      sampleTitle: sampleJob.title,
      sampleCompany: sampleJob.company,
      sampleUpstreamSource: sampleJob.upstreamSource,
      sampleHasCanonicalUrl: sampleJob.canonicalUrl !== null,
      sampleHasApplyUrl: sampleJob.applyUrl !== null,
    },
    llm: {
      model: llmEnv.model,
      score: scored.score,
      rubricLabel: scored.rubricLabel,
      recommendedMatched: scored.recommendedResumeId !== null,
      minYearsExp: scored.minYearsExp,
      riskNoteCount: scored.riskNotes.length,
      inputTokens: scored.inputTokens,
      outputTokens: scored.outputTokens,
      latencyMs: scored.latencyMs,
    },
  };

  process.stdout.write(`${logger.redact(JSON.stringify(summary, null, 2))}\n`);
}

void main().catch((error: unknown) => {
  const apiKey = readEnv('LLM_API_KEY');
  const logger = createLogger(apiKey ? [apiKey] : []);
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`smoke-live failed: ${logger.redact(message)}\n`);
  process.exitCode = 1;
});
