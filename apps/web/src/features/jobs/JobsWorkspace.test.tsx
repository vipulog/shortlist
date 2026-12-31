import type {
  JobDetailDto,
  JobListResponseDto,
  PreferencesDto,
  ResumeDto,
  ViewsSummaryDto,
} from '@shortlist/contracts';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobsWorkspace } from './JobsWorkspace.js';

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const RESUME_ID = '22222222-2222-4222-8222-222222222222';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeJobDetail(overrides?: Partial<JobDetailDto>): JobDetailDto {
  return {
    id: JOB_ID,
    source: 'freehire',
    upstreamSource: 'greenhouse',
    externalId: 'slug-1',
    canonicalUrl: 'javascript:alert(1)',
    applyUrl: 'https://example.com/apply/1',
    title: 'Backend Engineer',
    company: 'Acme Corp',
    location: 'Bengaluru',
    postedAt: '2026-12-26T00:00:00.000Z',
    discoveredAt: '2026-12-26T00:00:00.000Z',
    lastSeenAt: '2026-12-26T00:00:00.000Z',
    scoringStatus: 'scored',
    scoringError: null,
    ingestRunId: null,
    isStale: true,
    latestScore: {
      id: '33333333-3333-4333-8333-333333333333',
      jobId: JOB_ID,
      resumeSetHash: 'old-hash',
      modelId: 'gpt-test',
      promptVersion: 'v1',
      score: 82,
      rubricLabel: 'Strong',
      recommendedResumeId: RESUME_ID,
      recommendedResumeLabel: 'Backend Resume',
      reasoning: '<img src=x onerror=alert(1)> Strong TypeScript fit.',
      minYearsExp: 3,
      riskNotes: ['Night shift rotation required'],
      inputTokens: 120,
      outputTokens: 60,
      latencyMs: 250,
      createdAt: '2026-12-26T01:00:00.000Z',
    },
    application: {
      jobId: JOB_ID,
      status: 'new',
      chosenResumeId: null,
      chosenResumeLabel: null,
      followUpDate: null,
      notes: 'Initial note',
      appliedAt: null,
      closedAt: null,
      updatedAt: '2026-12-26T01:00:00.000Z',
    },
    jdText: '<script>window.__xss = true;</script>\nBuild reliable services.',
    scores: [],
    events: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        jobId: JOB_ID,
        eventType: 'created',
        fromStatus: null,
        toStatus: 'new',
        metadata: {},
        createdAt: '2026-12-26T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

function renderWorkspace(view: 'matches' | 'saved' | 'pipeline' | 'archive' = 'matches') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/${view}`]}>
        <JobsWorkspace view={view} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('JobsWorkspace', () => {
  it('shows setup banner linking to /settings when resumes or phrases are empty and wires summary links', async () => {
    const summary: ViewsSummaryDto = {
      overdueFollowUps: 2,
      activeInterviews: 1,
      unreviewedMatches: 4,
      lastRun: {
        id: '55555555-5555-4555-8555-555555555555',
        trigger: 'manual',
        status: 'partial',
        startedAt: '2026-12-27T00:00:00.000Z',
        finishedAt: '2026-12-27T00:05:00.000Z',
      },
    };
    const list: JobListResponseDto = { items: [], total: 0, limit: 50, offset: 0 };
    const prefs: PreferencesDto = {
      targetSearchPhrases: [],
      country: 'in',
      excludedTitleWords: [],
      freehireSourceTypes: ['ats', 'company'],
      freehireOpenWithinDays: 14,
      freehireCountriesOnly: false,
      updatedAt: '2026-12-27T00:00:00.000Z',
      runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
      resumeLimits: {
        maxResumes: 5,
        maxResumeBytes: 5_242_880,
        maxResumePages: 10,
        maxResumeChars: 6000,
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse(summary);
        }
        if (url.startsWith('/api/resumes')) {
          return jsonResponse([]);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse(prefs);
        }
        return jsonResponse(list);
      }),
    );

    renderWorkspace('matches');

    const settingsLink = await screen.findByRole('link', { name: /open settings/i });
    expect(settingsLink).toHaveAttribute('href', '/settings');

    expect(screen.getByRole('link', { name: /overdue follow-ups/i })).toHaveAttribute(
      'href',
      '/pipeline',
    );
    expect(screen.getByRole('link', { name: /active interviews/i })).toHaveAttribute(
      'href',
      '/pipeline',
    );
    expect(screen.getByRole('link', { name: /unreviewed matches/i })).toHaveAttribute(
      'href',
      '/matches',
    );
    expect(screen.getByRole('link', { name: /last run/i })).toHaveAttribute('href', '/runs');
    expect(screen.getByText('partial')).toBeInTheDocument();
  });

  it('opens drawer, renders untrusted text safely, enforces safe links, and handles rescore failures while keeping score', async () => {
    const user = userEvent.setup();
    const detail = makeJobDetail();
    const { jdText: _jd, scores: _s, events: _e, ...listItem } = detail;
    const resumes: ResumeDto[] = [
      {
        id: RESUME_ID,
        label: 'Backend Resume',
        originalFilename: 'backend.pdf',
        sha256: 'a'.repeat(64),
        byteSize: 1000,
        extractedText: 'Backend experience',
        scrubbedText: 'Backend experience',
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
    ];
    const prefs: PreferencesDto = {
      targetSearchPhrases: ['backend engineer'],
      country: 'in',
      excludedTitleWords: [],
      freehireSourceTypes: ['ats', 'company'],
      freehireOpenWithinDays: 14,
      freehireCountriesOnly: false,
      updatedAt: '2026-12-27T00:00:00.000Z',
      runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
      resumeLimits: {
        maxResumes: 5,
        maxResumeBytes: 5_242_880,
        maxResumePages: 10,
        maxResumeChars: 6000,
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/views/summary')) {
        return jsonResponse({
          overdueFollowUps: 0,
          activeInterviews: 0,
          unreviewedMatches: 1,
          lastRun: null,
        });
      }
      if (url.startsWith('/api/resumes')) {
        return jsonResponse(resumes);
      }
      if (url.startsWith('/api/preferences')) {
        return jsonResponse(prefs);
      }
      if (url === `/api/jobs/${JOB_ID}/rescore` && init?.method === 'POST') {
        return jsonResponse(
          { error: { code: 'LLM_UNAVAILABLE', message: 'Provider timeout' } },
          503,
        );
      }
      if (url === `/api/jobs/${JOB_ID}`) {
        return jsonResponse(detail);
      }
      return jsonResponse({ items: [listItem], total: 1, limit: 50, offset: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWorkspace('matches');

    expect(await screen.findByText('Stale')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Backend Engineer' }));

    const dialog = await screen.findByRole('dialog', { name: /backend engineer details/i });
    expect(dialog).toHaveTextContent('<script>window.__xss = true;</script>');
    expect(dialog).toHaveTextContent('<img src=x onerror=alert(1)> Strong TypeScript fit.');
    expect(dialog).toHaveTextContent('Night shift rotation required');
    expect(dialog.querySelector('script')).toBeNull();
    expect(dialog.querySelector('img')).toBeNull();

    // Unsafe javascript: canonicalUrl is suppressed; safe https: applyUrl is rendered with rel.
    expect(screen.queryByRole('link', { name: /posting/i })).not.toBeInTheDocument();
    const applyLink = screen.getByRole('link', { name: /apply link/i });
    expect(applyLink).toHaveAttribute('href', 'https://example.com/apply/1');
    expect(applyLink).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(screen.getByRole('button', { name: /re-score/i }));
    expect(await screen.findByText(/llm unavailable: provider timeout/i)).toBeInTheDocument();
    // Existing score remains visible after failed re-score.
    expect(dialog).toHaveTextContent('82');
  });

  it('shows paused warning instead of Scoring failed for failed jobs paused by circuit breaker', async () => {
    const user = userEvent.setup();
    const pausedJob = makeJobDetail({
      id: '77777777-7777-4777-8777-777777777777',
      title: 'Paused Retry Role',
      scoringStatus: 'failed',
      scoringError: 'paused_circuit_open',
      latestScore: null,
      scores: [],
    });
    const { jdText: _jd, scores: _s, events: _e, ...listItem } = pausedJob;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse({
            userId: 1,
            email: 'owner@example.com',
            llmConfigured: true,
            ownerTz: 'Asia/Kolkata',
          });
        }
        if (url === `/api/jobs/${pausedJob.id}`) {
          return jsonResponse(pausedJob);
        }
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse({
            overdueFollowUps: 0,
            activeInterviews: 0,
            unreviewedMatches: 1,
            lastRun: null,
          });
        }
        if (url.startsWith('/api/resumes')) {
          const resumes: ResumeDto[] = [
            {
              id: RESUME_ID,
              label: 'Backend Resume',
              originalFilename: 'backend.pdf',
              sha256: 'a'.repeat(64),
              byteSize: 1000,
              extractedText: 'Backend experience',
              scrubbedText: 'Backend experience',
              createdAt: '2026-12-20T00:00:00.000Z',
              updatedAt: '2026-12-20T00:00:00.000Z',
            },
          ];
          return jsonResponse(resumes);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse({
            targetSearchPhrases: ['backend'],
            country: 'in',
            excludedTitleWords: [],
            freehireSourceTypes: ['ats'],
            freehireOpenWithinDays: 14,
            freehireCountriesOnly: false,
            updatedAt: '2026-12-27T00:00:00.000Z',
            runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
            resumeLimits: {
              maxResumes: 5,
              maxResumeBytes: 5_242_880,
              maxResumePages: 10,
              maxResumeChars: 6000,
            },
          });
        }
        return jsonResponse({ items: [listItem], total: 1, limit: 50, offset: 0 });
      }),
    );

    renderWorkspace('matches');
    await user.click(await screen.findByRole('button', { name: 'Paused Retry Role' }));

    const dialog = await screen.findByRole('dialog', { name: /paused retry role details/i });
    expect(dialog).toHaveTextContent(/scoring paused by circuit breaker/i);
    expect(dialog).not.toHaveTextContent('Scoring failed');
  });

  it('submits manual JD modal omitting blank URL and validates invalid schemes', async () => {
    const user = userEvent.setup();
    const created = makeJobDetail({
      id: '66666666-6666-4666-8666-666666666666',
      source: 'manual',
      canonicalUrl: null,
      applyUrl: null,
      title: 'Systems Engineer',
      company: 'Manual Labs',
    });

    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/jobs/manual' && init?.method === 'POST') {
          capturedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return jsonResponse(created, 201);
        }
        if (url === `/api/jobs/${created.id}`) {
          return jsonResponse(created);
        }
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse({
            overdueFollowUps: 0,
            activeInterviews: 0,
            unreviewedMatches: 0,
            lastRun: null,
          });
        }
        if (url.startsWith('/api/resumes')) {
          return jsonResponse([]);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse({
            targetSearchPhrases: ['systems'],
            country: 'in',
            excludedTitleWords: [],
            freehireSourceTypes: ['ats'],
            freehireOpenWithinDays: 14,
            freehireCountriesOnly: false,
            updatedAt: '2026-12-27T00:00:00.000Z',
          });
        }
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }),
    );

    renderWorkspace('matches');

    const pasteButtons = await screen.findAllByRole('button', { name: /paste jd/i });
    await user.click(pasteButtons[0]!);

    const titleInput = screen.getByLabelText(/^title$/i);
    expect(titleInput).toHaveFocus();

    await user.type(titleInput, 'Systems Engineer');
    await user.type(screen.getByLabelText(/^company$/i), 'Manual Labs');
    await user.type(screen.getByLabelText(/posting url/i), 'javascript:alert(1)');
    await user.type(screen.getByLabelText(/job description/i), 'Work on distributed storage.');
    await user.click(screen.getByRole('button', { name: /save posting/i }));

    expect(
      await screen.findByText(/enter a valid http:\/\/ or https:\/\/ url/i),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/posting url/i));
    await user.click(screen.getByRole('button', { name: /save posting/i }));

    await waitFor(() => {
      expect(capturedBody).toEqual({
        title: 'Systems Engineer',
        company: 'Manual Labs',
        jdText: 'Work on distributed storage.',
      });
    });

    const drawer = await screen.findByRole('dialog', { name: /systems engineer details/i });
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(pasteButtons[0]).not.toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /systems engineer details/i })).toBeNull();
  });

  it('clears stale validation errors when Paste JD modal is closed and reopened', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse({
            userId: 1,
            email: 'owner@example.com',
            llmConfigured: true,
            ownerTz: 'Asia/Kolkata',
          });
        }
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse({
            overdueFollowUps: 0,
            activeInterviews: 0,
            unreviewedMatches: 0,
            lastRun: null,
          });
        }
        if (url.startsWith('/api/resumes')) {
          return jsonResponse([]);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse({
            targetSearchPhrases: ['systems'],
            country: 'in',
            excludedTitleWords: [],
            freehireSourceTypes: ['ats'],
            freehireOpenWithinDays: 14,
            freehireCountriesOnly: false,
            updatedAt: '2026-12-27T00:00:00.000Z',
            runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
            resumeLimits: {
              maxResumes: 5,
              maxResumeBytes: 5_242_880,
              maxResumePages: 10,
              maxResumeChars: 6000,
            },
          });
        }
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }),
    );

    renderWorkspace('matches');
    const pasteButtons = await screen.findAllByRole('button', { name: /paste jd/i });
    await user.click(pasteButtons[0]!);
    await user.click(screen.getByRole('button', { name: /save posting/i }));
    expect(await screen.findByText('Title is required.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(pasteButtons[0]!);
    expect(screen.queryByText('Title is required.')).toBeNull();
  });

  it('passes filter and sort selections to GET /api/jobs', async () => {
    const user = userEvent.setup();
    const seenUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        seenUrls.push(url);
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse({
            overdueFollowUps: 0,
            activeInterviews: 0,
            unreviewedMatches: 0,
            lastRun: null,
          });
        }
        if (url.startsWith('/api/resumes')) {
          return jsonResponse([]);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse({
            targetSearchPhrases: ['backend'],
            country: 'in',
            excludedTitleWords: [],
            freehireSourceTypes: ['ats'],
            freehireOpenWithinDays: 14,
            freehireCountriesOnly: false,
            updatedAt: '2026-12-27T00:00:00.000Z',
          });
        }
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }),
    );

    renderWorkspace('matches');
    await screen.findByText('No unreviewed matches');

    await user.selectOptions(screen.getByLabelText(/minimum score/i), '75');
    await user.selectOptions(screen.getByLabelText(/maximum years experience/i), '3');
    await user.click(screen.getByLabelText(/include unknown years/i));
    await user.selectOptions(screen.getByLabelText(/sort jobs/i), 'score');

    await waitFor(() => {
      expect(
        seenUrls.some(
          (url) =>
            url.includes('minScore=75') &&
            url.includes('maxYearsExp=3') &&
            url.includes('includeUnknownYears=false') &&
            url.includes('sort=score'),
        ),
      ).toBe(true);
    });
  });

  it('saves quick action and drawer notes edits via PATCH /api/applications/:jobId', async () => {
    const user = userEvent.setup();
    const detail = makeJobDetail();
    const { jdText: _jd, scores: _s, events: _e, ...listItem } = detail;
    const patchPayloads: unknown[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === `/api/applications/${JOB_ID}` && init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          patchPayloads.push(body);
          return jsonResponse({
            ...detail.application,
            ...(typeof body['status'] === 'string' ? { status: body['status'] } : {}),
            ...(typeof body['notes'] === 'string' ? { notes: body['notes'] } : {}),
          });
        }
        if (url === `/api/jobs/${JOB_ID}`) {
          return jsonResponse(detail);
        }
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse({
            overdueFollowUps: 0,
            activeInterviews: 0,
            unreviewedMatches: 1,
            lastRun: null,
          });
        }
        if (url.startsWith('/api/resumes')) {
          return jsonResponse([]);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse({
            targetSearchPhrases: ['backend'],
            country: 'in',
            excludedTitleWords: [],
            freehireSourceTypes: ['ats'],
            freehireOpenWithinDays: 14,
            freehireCountriesOnly: false,
            updatedAt: '2026-12-27T00:00:00.000Z',
          });
        }
        return jsonResponse({ items: [listItem], total: 1, limit: 50, offset: 0 });
      }),
    );

    renderWorkspace('matches');

    await user.click(await screen.findByRole('button', { name: 'Save Backend Engineer' }));
    await waitFor(() => {
      expect(patchPayloads).toContainEqual({ status: 'saved' });
    });

    await user.click(screen.getByRole('button', { name: 'Backend Engineer' }));
    const notesBox = await screen.findByLabelText(/^notes$/i);
    await user.clear(notesBox);
    await user.type(notesBox, 'Follow up with hiring manager');
    await user.click(screen.getByRole('button', { name: /save notes/i }));

    await waitFor(() => {
      expect(patchPayloads).toContainEqual({ notes: 'Follow up with hiring manager' });
    });
  });

  it('shows error banner with retry when job listing fails', async () => {
    const user = userEvent.setup();
    let jobCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/jobs?')) {
          jobCalls += 1;
          if (jobCalls === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' } },
              500,
            );
          }
          return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
        }
        if (url.startsWith('/api/views/summary')) {
          return jsonResponse({
            overdueFollowUps: 0,
            activeInterviews: 0,
            unreviewedMatches: 0,
            lastRun: null,
          });
        }
        if (url.startsWith('/api/resumes')) {
          return jsonResponse([]);
        }
        if (url.startsWith('/api/preferences')) {
          return jsonResponse({
            targetSearchPhrases: ['backend'],
            country: 'in',
            excludedTitleWords: [],
            freehireSourceTypes: ['ats'],
            freehireOpenWithinDays: 14,
            freehireCountriesOnly: false,
            updatedAt: '2026-12-27T00:00:00.000Z',
          });
        }
        return jsonResponse({}, 404);
      }),
    );

    renderWorkspace('matches');

    expect(await screen.findByText(/unable to load postings right now/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^retry$/i }));
    expect(await screen.findByText('No unreviewed matches')).toBeInTheDocument();
  });
});
