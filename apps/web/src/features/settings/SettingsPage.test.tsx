import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from './SettingsPage.js';

function renderSettingsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings']}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/login" element={<div>Login View</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SettingsPage', () => {
  it('composes resumes, preferences, degraded LLM status, and signs out cleanly', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/resumes') {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/preferences') {
          return new Response(
            JSON.stringify({
              targetSearchPhrases: [],
              country: 'in',
              excludedTitleWords: [],
              freehireSourceTypes: ['ats', 'company'],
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
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/auth/me') {
          return new Response(
            JSON.stringify({
              userId: 1,
              email: 'owner@example.com',
              llmConfigured: false,
              ownerTz: 'Asia/Kolkata',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/auth/logout' && init?.method === 'POST') {
          return new Response(null, { status: 204 });
        }
        return new Response(null, { status: 404 });
      }),
    );

    renderSettingsPage();

    expect(await screen.findByRole('heading', { name: 'Resumes' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Search Preferences' })).toBeInTheDocument();
    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(screen.getByText('Not configured')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Login View')).toBeInTheDocument();
  });

  it('shows retry button when account details fail to load and refetches on click', async () => {
    const user = userEvent.setup();
    let meCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/resumes') {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/preferences') {
          return new Response(
            JSON.stringify({
              targetSearchPhrases: [],
              country: 'in',
              excludedTitleWords: [],
              freehireSourceTypes: ['ats', 'company'],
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
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/auth/me') {
          meCalls += 1;
          if (meCalls === 1) {
            return new Response(
              JSON.stringify({
                error: { code: 'INTERNAL_ERROR', message: 'Database unavailable' },
              }),
              { status: 500, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              userId: 1,
              email: 'owner@example.com',
              llmConfigured: true,
              ownerTz: 'Asia/Kolkata',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    renderSettingsPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load account details.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();
    expect(screen.getByText('Configured')).toBeInTheDocument();
    expect(meCalls).toBe(2);
  });

  it('refetches /api/auth/me when revisiting /settings to pick up updated llmConfigured', async () => {
    let meCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/resumes') {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/preferences') {
          return new Response(
            JSON.stringify({
              targetSearchPhrases: [],
              country: 'in',
              excludedTitleWords: [],
              freehireSourceTypes: ['ats', 'company'],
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
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/auth/me') {
          meCalls += 1;
          return new Response(
            JSON.stringify({
              userId: 1,
              email: 'owner@example.com',
              llmConfigured: meCalls > 1,
              ownerTz: 'Asia/Kolkata',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const first = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Not configured')).toBeInTheDocument();
    first.unmount();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Configured')).toBeInTheDocument();
    expect(meCalls).toBe(2);
  });
});
