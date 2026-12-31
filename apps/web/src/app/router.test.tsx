import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appRoutes } from './routes.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderAt(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(appRoutes, { initialEntries: [initialEntry] });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

function stubWorkspaceApi(statusBody: { setupComplete: boolean; authenticated: boolean }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/status') {
        return jsonResponse(statusBody);
      }
      if (url === '/api/auth/me') {
        return jsonResponse({
          userId: 1,
          email: 'owner@example.com',
          llmConfigured: true,
          ownerTz: 'Asia/Kolkata',
        });
      }
      if (url === '/api/views/summary') {
        return jsonResponse({
          overdueFollowUps: 0,
          activeInterviews: 0,
          unreviewedMatches: 0,
          lastRun: null,
        });
      }
      if (url === '/api/resumes') {
        return jsonResponse([]);
      }
      if (url === '/api/preferences') {
        return jsonResponse({
          targetSearchPhrases: [],
          country: 'in',
          excludedTitleWords: [],
          freehireSourceTypes: ['ats'],
          freehireOpenWithinDays: 14,
          freehireCountriesOnly: false,
          updatedAt: '2026-12-28T10:00:00.000Z',
          runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
          resumeLimits: {
            maxResumes: 5,
            maxResumeBytes: 5_242_880,
            maxResumePages: 10,
            maxResumeChars: 6000,
          },
        });
      }
      if (url.startsWith('/api/jobs')) {
        return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url === '/api/ingest/runs') {
        return jsonResponse([]);
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('app router and auth guard', () => {
  it('redirects protected routes to /setup when owner setup is incomplete', async () => {
    stubWorkspaceApi({ setupComplete: false, authenticated: false });
    const { router } = renderAt('/matches');

    expect(
      await screen.findByRole('heading', { name: 'Create owner account' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/setup');
  });

  it('redirects protected routes to /login when setup is complete but unauthenticated', async () => {
    stubWorkspaceApi({ setupComplete: true, authenticated: false });
    const { router } = renderAt('/saved');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('shows an error banner with retry instead of redirecting when auth status fails', async () => {
    const user = userEvent.setup();
    let shouldFail = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/status') {
          if (shouldFail) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Server unavailable' } },
              503,
            );
          }
          return jsonResponse({ setupComplete: true, authenticated: false });
        }
        return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }),
    );

    const { router } = renderAt('/matches');

    expect(await screen.findByRole('heading', { name: 'Unable to reach API' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/matches');

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('resets JobsWorkspace filter state when switching views via key={view}', async () => {
    const user = userEvent.setup();
    stubWorkspaceApi({ setupComplete: true, authenticated: true });
    renderAt('/matches');

    const searchInput = await screen.findByRole('searchbox');
    await user.type(searchInput, 'postgresql');
    expect(searchInput).toHaveValue('postgresql');

    await user.click(screen.getByRole('link', { name: 'Saved' }));
    const savedSearch = await screen.findByRole('searchbox');
    expect(savedSearch).toHaveValue('');
  });

  it('renders Runs and Settings routes for authenticated sessions', async () => {
    const user = userEvent.setup();
    stubWorkspaceApi({ setupComplete: true, authenticated: true });
    renderAt('/runs');

    expect(await screen.findByRole('heading', { name: 'Runs' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
  });
});
