import '@testing-library/jest-dom/vitest';
import type { IngestRunDto, PreferencesDto } from '@shortlist/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunsPage } from './RunsPage.js';

const DEFAULT_ME = {
  userId: 1,
  email: 'owner@example.com',
  llmConfigured: true,
  ownerTz: 'Asia/Kolkata',
};

const DEFAULT_PREFS: PreferencesDto = {
  targetSearchPhrases: ['backend engineer', 'go developer'],
  country: 'in',
  excludedTitleWords: [],
  freehireSourceTypes: ['ats', 'company'],
  freehireOpenWithinDays: 14,
  freehireCountriesOnly: false,
  updatedAt: '2026-12-28T09:00:00Z',
  runLimits: {
    maxFetchedPerRun: 500,
    maxJobsScoredPerRun: 50,
    maxPagesPerPhrase: 3,
  },
  resumeLimits: {
    maxResumes: 5,
    maxResumeBytes: 5_242_880,
    maxResumePages: 10,
    maxResumeChars: 6000,
  },
};

function makeRun(overrides: Partial<IngestRunDto> = {}): IngestRunDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    trigger: 'manual',
    status: 'completed',
    phrases: ['backend engineer'],
    counts: {
      fetched: 12,
      droppedExcluded: 2,
      deduped: 4,
      inserted: 6,
      scored: 5,
      failedScoring: 0,
      deferredBacklog: 1,
    },
    fetchCapped: false,
    providerRequests: [],
    llmCalls: 5,
    llmInputTokens: 6200,
    llmOutputTokens: 480,
    errors: [],
    startedAt: '2026-12-28T09:00:00Z',
    finishedAt: '2026-12-28T09:01:00Z',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithQueryClient() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <RunsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { queryClient, invalidateSpy };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('RunsPage', () => {
  it('renders empty state and starts a manual run on button click', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return jsonResponse(DEFAULT_ME);
      }
      if (url === '/api/preferences') {
        return jsonResponse(DEFAULT_PREFS);
      }
      if (url === '/api/ingest/runs' && init?.method === 'POST') {
        return jsonResponse({ runId: '22222222-2222-4222-8222-222222222222' }, 202);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithQueryClient();

    expect(await screen.findByText(/no discovery runs yet/i)).toBeInTheDocument();

    const runButtons = screen.getAllByRole('button', { name: 'Run Search' });
    await user.click(runButtons[0]!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/ingest/runs',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('displays counts, token totals, and plain-text escaped errors without injecting HTML', async () => {
    const xssError = '<img src=x onerror="window.__xss=1"> ignored_params=reality';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        return jsonResponse([
          makeRun({
            status: 'partial',
            counts: {
              fetched: 12,
              droppedExcluded: 3,
              deduped: 4,
              inserted: 5,
              scored: 4,
              failedScoring: 1,
              deferredBacklog: 2,
            },
            llmInputTokens: 6200,
            llmOutputTokens: 480,
            errors: [xssError],
          }),
        ]);
      }),
    );

    renderWithQueryClient();

    expect(await screen.findByText('Partial')).toBeInTheDocument();
    expect(screen.getByText('6,200 / 480')).toBeInTheDocument();
    expect(screen.getByText('5 calls')).toBeInTheDocument();
    expect(screen.getByText(xssError)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    const errorHeading = screen.getByText('Errors (1)');
    expect(errorHeading).toHaveClass('text-warning');
    expect(errorHeading.closest('tr')).toHaveClass('bg-warning-tint/40');
  });

  it('styles failed run error sub-rows with danger tokens', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        return jsonResponse([
          makeRun({
            id: 'failed-run',
            status: 'failed',
            counts: {
              fetched: 0,
              droppedExcluded: 0,
              deduped: 0,
              inserted: 0,
              scored: 0,
              failedScoring: 0,
              deferredBacklog: 0,
            },
            llmCalls: 0,
            llmInputTokens: 0,
            llmOutputTokens: 0,
            errors: ['Provider request timed out'],
          }),
        ]);
      }),
    );

    renderWithQueryClient();

    const errorHeading = await screen.findByText('Errors (1)');
    expect(screen.getByText('Provider request timed out')).toBeInTheDocument();
    expect(errorHeading).toHaveClass('text-danger');
    expect(errorHeading.closest('tr')).toHaveClass('bg-danger-tint/40');
    const failedBadges = screen.getAllByText('Failed', { selector: 'span' });
    expect(failedBadges).toHaveLength(1);
    expect(failedBadges[0]).toHaveClass('bg-danger-tint', 'text-danger');
  });

  it('disables actions while running, polls every 2s, stops on terminal status, and invalidates caches', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let getCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return jsonResponse(DEFAULT_ME);
      }
      if (url === '/api/preferences') {
        return jsonResponse(DEFAULT_PREFS);
      }
      getCount += 1;
      if (getCount === 1) {
        return jsonResponse([makeRun({ status: 'running', finishedAt: null })]);
      }
      return jsonResponse([makeRun({ status: 'completed' })]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { invalidateSpy } = renderWithQueryClient();

    expect(await screen.findByText(/updating every 2 seconds/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run Search' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry failed scoring' })).toBeDisabled();

    await vi.advanceTimersByTimeAsync(2100);

    expect(await screen.findByText('Completed')).toBeInTheDocument();
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['jobs'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['summary'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['runs'] });
    });

    const callsAfterComplete = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetchMock.mock.calls.length).toBe(callsAfterComplete);
  });

  it('triggers retry-failed scoring and surfaces 409 conflict messages inline', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/me') {
        return jsonResponse(DEFAULT_ME);
      }
      if (url === '/api/preferences') {
        return jsonResponse(DEFAULT_PREFS);
      }
      if (url === '/api/ingest/runs/retry-failed' && init?.method === 'POST') {
        return jsonResponse(
          { error: { code: 'CONFLICT', message: 'An ingestion run is already active' } },
          409,
        );
      }
      return jsonResponse([makeRun()]);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithQueryClient();

    const retryButton = await screen.findByRole('button', { name: 'Retry failed scoring' });
    await user.click(retryButton);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An ingestion run is already active',
    );
  });

  it('shows inline error banner with retry action when loading runs fails', async () => {
    const user = userEvent.setup();
    let failedOnce = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        if (!failedOnce) {
          failedOnce = true;
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' } },
            500,
          );
        }
        return jsonResponse([makeRun()]);
      }),
    );

    renderWithQueryClient();

    expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Completed')).toBeInTheDocument();
  });

  it('shows pre-run config summary and a neutral cap-reached info note without errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        return jsonResponse([
          makeRun({
            id: 'capped-run',
            status: 'completed',
            fetchCapped: true,
            counts: {
              fetched: 500,
              droppedExcluded: 10,
              deduped: 40,
              inserted: 450,
              scored: 50,
              failedScoring: 0,
              deferredBacklog: 400,
            },
            providerRequests: [
              {
                phrase: 'backend engineer',
                page: 0,
                offset: 0,
                status: 200,
                durationMs: 120,
                returned: 42,
                total: 200,
              },
            ],
            errors: [],
          }),
          makeRun({
            id: 'uncapped-run',
            status: 'completed',
            counts: {
              fetched: 12,
              droppedExcluded: 0,
              deduped: 0,
              inserted: 12,
              scored: 12,
              failedScoring: 0,
              deferredBacklog: 0,
            },
            errors: [],
          }),
        ]);
      }),
    );

    renderWithQueryClient();

    expect(await screen.findByText('Phrases')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Sources')).toBeInTheDocument();
    expect(screen.getByText('ATS, Company')).toBeInTheDocument();
    expect(screen.getByText('Window')).toBeInTheDocument();
    expect(screen.getByText('14 days')).toBeInTheDocument();
    expect(screen.getByText('Run cap')).toBeInTheDocument();
    expect(screen.getByText(/500 fetch/)).toBeInTheDocument();
    expect(screen.getByText(/50 score/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit settings' })).toHaveAttribute(
      'href',
      '/settings',
    );

    const capNotices = screen.getAllByText('Fetch cap reached — more matches available');
    expect(capNotices).toHaveLength(1);
    expect(screen.queryByText(/Errors \(/)).not.toBeInTheDocument();
  });

  it('uses persisted fetchCapped rather than comparing against current maxFetchedPerRun', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          return jsonResponse({
            ...DEFAULT_PREFS,
            runLimits: {
              ...DEFAULT_PREFS.runLimits,
              maxFetchedPerRun: 10,
            },
          });
        }
        return jsonResponse([
          makeRun({
            id: 'historical-uncapped',
            fetchCapped: false,
            counts: {
              fetched: 25,
              droppedExcluded: 0,
              deduped: 0,
              inserted: 25,
              scored: 25,
              failedScoring: 0,
              deferredBacklog: 0,
            },
          }),
          makeRun({
            id: 'historical-capped',
            fetchCapped: true,
            counts: {
              fetched: 5,
              droppedExcluded: 0,
              deduped: 0,
              inserted: 5,
              scored: 5,
              failedScoring: 0,
              deferredBacklog: 0,
            },
          }),
        ]);
      }),
    );

    renderWithQueryClient();

    expect(await screen.findAllByText('Fetch cap reached')).toHaveLength(1);
  });

  it('shows inline error alert with retry and Edit settings link when loading preferences fails', async () => {
    const user = userEvent.setup();
    let prefsCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          prefsCalls += 1;
          if (prefsCalls === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Preferences unavailable' } },
              500,
            );
          }
          return jsonResponse(DEFAULT_PREFS);
        }
        return jsonResponse([makeRun()]);
      }),
    );

    renderWithQueryClient();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Preferences unavailable');
    expect(screen.getByRole('link', { name: 'Edit settings' })).toHaveAttribute(
      'href',
      '/settings',
    );

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Phrases')).toBeInTheDocument();
    expect(prefsCalls).toBe(2);
  });

  it('excludes trailing truncation sentinel from Errors count and renders it as muted footer', async () => {
    const fiftyErrors = Array.from({ length: 50 }, (_, idx) => `err-${idx + 1}`);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/me') {
          return jsonResponse(DEFAULT_ME);
        }
        if (url === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        return jsonResponse([
          makeRun({
            id: 'singular-sentinel',
            status: 'failed',
            errors: [...fiftyErrors, '... (1 additional error truncated)'],
          }),
          makeRun({
            id: 'swept-sentinel',
            status: 'failed',
            errors: [
              ...fiftyErrors,
              'interrupted_by_restart',
              '... (2 additional errors truncated)',
            ],
          }),
          makeRun({
            id: 'sentinel-only',
            status: 'failed',
            errors: ['... (3 additional errors truncated)'],
          }),
        ]);
      }),
    );

    renderWithQueryClient();

    expect(await screen.findByText('Errors (50)')).toBeInTheDocument();
    expect(screen.getByText('Errors (51)')).toBeInTheDocument();
    expect(screen.queryByText('Errors (52)')).not.toBeInTheDocument();
    expect(screen.queryByText('Errors (0)')).not.toBeInTheDocument();

    const singularFooter = screen.getByText('... (1 additional error truncated)');
    expect(singularFooter.tagName).toBe('P');
    expect(singularFooter).toHaveClass('text-ink-muted');
    expect(singularFooter).not.toHaveClass('font-mono');
    expect(singularFooter.closest('td')?.querySelectorAll('li')).toHaveLength(50);

    const sweptFooter = screen.getByText('... (2 additional errors truncated)');
    expect(sweptFooter.tagName).toBe('P');
    expect(sweptFooter.closest('td')?.querySelectorAll('li')).toHaveLength(51);

    const onlyFooter = screen.getByText('... (3 additional errors truncated)');
    expect(onlyFooter.closest('td')?.querySelectorAll('li')).toHaveLength(0);
    expect(onlyFooter.closest('td')?.firstChild).toHaveTextContent('Errors');
  });
});
