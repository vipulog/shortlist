import '@testing-library/jest-dom/vitest';
import type { IngestRunDto } from '@shortlist/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunsPage } from './RunsPage.js';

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
    <QueryClientProvider client={queryClient}>
      <RunsPage />
    </QueryClientProvider>,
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
      vi.fn(async () =>
        jsonResponse([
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
        ]),
      ),
    );

    renderWithQueryClient();

    expect(await screen.findByText('Partial')).toBeInTheDocument();
    expect(screen.getByText('6,200 / 480')).toBeInTheDocument();
    expect(screen.getByText('5 calls')).toBeInTheDocument();
    expect(screen.getByText(xssError)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('disables actions while running, polls every 2s, stops on terminal status, and invalidates caches', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let getCount = 0;
    const fetchMock = vi.fn(async () => {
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
      vi.fn(async () => {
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
});
