import http from 'node:http';
import { URL } from 'node:url';

const HOST = '127.0.0.1';
const PORT = Number(process.env['STUB_PORT'] ?? '4199');

type StubFreehireJob = {
  public_slug: string;
  source: string;
  source_type: 'ats' | 'company' | 'aggregator';
  external_id: string;
  url: string;
  apply_url: string;
  title: string;
  company: string;
  location: string;
  countries: string[];
  description: string;
  posted_at: string;
  closed_at: string | null;
  enrichment: {
    seniority: string;
    experience_years_min: number;
    posting_language: string;
  };
};

type LlmScorePayload = {
  score: number;
  recommendedResumeId: string | null;
  reasoning: string;
  minYearsExp: number | null;
  riskNotes: string[];
};

type StubState = {
  freehireJobs: StubFreehireJob[];
  failLlmTitleIncludes: string[];
  llmDefaultScore: LlmScorePayload;
  llmScoreByTitleIncludes: Array<{ match: string; response: LlmScorePayload }>;
  freehireSearches: string[];
  llmCalls: number;
  llmFailedCalls: number;
};

type ControlPatch = {
  reset?: boolean;
  clearCounts?: boolean;
  freehireJobs?: StubFreehireJob[];
  failLlmTitleIncludes?: string[];
  llmDefaultScore?: LlmScorePayload;
  llmScoreByTitleIncludes?: Array<{ match: string; response: LlmScorePayload }>;
};

function createDefaultState(): StubState {
  return {
    freehireJobs: [
      {
        public_slug: 'stubbed-go-engineer-example-0001',
        source: 'betterteam',
        source_type: 'ats',
        external_id: 'example:go-1',
        url: '',
        apply_url: `http://${HOST}:${PORT}/apply/stubbed-go-engineer-example-0001`,
        title: 'Stubbed Go Engineer',
        company: 'Example Cloud',
        location: 'Bengaluru, IN',
        countries: ['in'],
        description:
          'Build resilient Go and PostgreSQL backend services, ingestion pipelines, and REST APIs.',
        posted_at: '2026-12-28T09:00:00Z',
        closed_at: null,
        enrichment: {
          seniority: 'mid',
          experience_years_min: 3,
          posting_language: 'en',
        },
      },
    ],
    failLlmTitleIncludes: [],
    llmDefaultScore: {
      score: 84,
      recommendedResumeId: 'Resume 1',
      reasoning:
        'Strong overlap across TypeScript, Node.js, PostgreSQL, and production backend API ownership.',
      minYearsExp: 3,
      riskNotes: ['Hybrid schedule mentions 2 days onsite per week.'],
    },
    llmScoreByTitleIncludes: [],
    freehireSearches: [],
    llmCalls: 0,
    llmFailedCalls: 0,
  };
}

let state: StubState = createDefaultState();

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function extractUserText(rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      messages?: Array<{ role?: string; content?: unknown }>;
    };
    const messages = parsed.messages ?? [];
    const userMessage = messages.find((msg) => msg.role === 'user');
    if (typeof userMessage?.content === 'string') {
      return userMessage.content;
    }
    return rawBody;
  } catch {
    return rawBody;
  }
}

function handleControlPost(rawBody: string, res: http.ServerResponse): void {
  const patch = JSON.parse(rawBody || '{}') as ControlPatch;
  if (patch.reset) {
    state = createDefaultState();
  }
  if (patch.clearCounts) {
    state.freehireSearches = [];
    state.llmCalls = 0;
    state.llmFailedCalls = 0;
  }
  if (patch.freehireJobs !== undefined) {
    state.freehireJobs = patch.freehireJobs;
  }
  if (patch.failLlmTitleIncludes !== undefined) {
    state.failLlmTitleIncludes = patch.failLlmTitleIncludes;
  }
  if (patch.llmDefaultScore !== undefined) {
    state.llmDefaultScore = patch.llmDefaultScore;
  }
  if (patch.llmScoreByTitleIncludes !== undefined) {
    state.llmScoreByTitleIncludes = patch.llmScoreByTitleIncludes;
  }
  sendJson(res, 200, { ok: true, state });
}

function handleFreehireSearch(url: URL, res: http.ServerResponse): void {
  const phrase = url.searchParams.get('q') ?? '';
  const limit = Number(url.searchParams.get('limit') ?? '100');
  const offset = Number(url.searchParams.get('offset') ?? '0');
  state.freehireSearches.push(phrase);

  const pageItems = state.freehireJobs.slice(offset, offset + limit);
  sendJson(res, 200, {
    data: pageItems,
    meta: {
      total: state.freehireJobs.length,
      limit,
      offset,
    },
  });
}

function handleChatCompletions(rawBody: string, res: http.ServerResponse): void {
  state.llmCalls += 1;
  const userText = extractUserText(rawBody);
  const lowerText = userText.toLowerCase();

  const shouldFail = state.failLlmTitleIncludes.some((needle) =>
    lowerText.includes(needle.toLowerCase()),
  );
  if (shouldFail) {
    state.llmFailedCalls += 1;
    sendJson(res, 500, {
      error: {
        message: 'Stubbed LLM server failure for partial run verification',
        type: 'server_error',
      },
    });
    return;
  }

  const override = state.llmScoreByTitleIncludes.find((entry) =>
    lowerText.includes(entry.match.toLowerCase()),
  );
  const payload = override ? override.response : state.llmDefaultScore;

  sendJson(res, 200, {
    id: `chatcmpl-e2e-${state.llmCalls}`,
    object: 'chat.completion',
    created: 1766908800,
    model: 'stub-model',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: JSON.stringify(payload),
        },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: 1200,
      completion_tokens: 90,
      total_tokens: 1290,
    },
  });
}

const server = http.createServer((req, res) => {
  void (async () => {
    const method = req.method ?? 'GET';
    const requestUrl = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);

    if (method === 'GET' && requestUrl.pathname === '/health') {
      sendJson(res, 200, { database: 'up', status: 'ok' });
      return;
    }

    if (method === 'GET' && requestUrl.pathname === '/__control') {
      sendJson(res, 200, state);
      return;
    }

    if (method === 'POST' && requestUrl.pathname === '/__control') {
      const rawBody = await readBody(req);
      handleControlPost(rawBody, res);
      return;
    }

    if (method === 'GET' && requestUrl.pathname === '/api/v1/agent/jobs/search') {
      handleFreehireSearch(requestUrl, res);
      return;
    }

    if (method === 'POST' && requestUrl.pathname === '/v1/chat/completions') {
      const rawBody = await readBody(req);
      handleChatCompletions(rawBody, res);
      return;
    }

    sendJson(res, 404, { error: `Unhandled stub route: ${method} ${requestUrl.pathname}` });
  })().catch((error: unknown) => {
    if (!res.headersSent) {
      const message = error instanceof Error ? error.message : String(error);
      sendJson(res, 500, { error: message });
    }
  });
});

let closing = false;
function shutdown(): void {
  if (closing) {
    return;
  }
  closing = true;
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, HOST, () => {
  process.stdout.write(`E2E stub server listening on http://${HOST}:${PORT}\n`);
});
