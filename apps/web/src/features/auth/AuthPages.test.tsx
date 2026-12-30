import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from './LoginPage.js';
import { SetupPage } from './SetupPage.js';

function renderAuthRoute(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/matches" element={<div>Matches Workspace</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('auth pages', () => {
  it('redirects /setup to /login once owner setup is complete', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ setupComplete: true, authenticated: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    renderAuthRoute('/setup');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows inline 401 error on invalid login without redirect loop', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/status') {
          return new Response(JSON.stringify({ setupComplete: true, authenticated: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    renderAuthRoute('/login');
    await user.type(await screen.findByLabelText('Email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('submits setup and navigates to /matches on 201', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/status') {
          return new Response(JSON.stringify({ setupComplete: false, authenticated: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            userId: 1,
            email: 'owner@example.com',
            llmConfigured: false,
            ownerTz: 'Asia/Kolkata',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    renderAuthRoute('/setup');
    await user.type(await screen.findByLabelText('Email'), 'owner@example.com');
    await user.type(screen.getByLabelText('Password'), 'strong-password');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Matches Workspace')).toBeInTheDocument();
  });

  it('renders retry button on /login when auth status fails and refetches on click', async () => {
    const user = userEvent.setup();
    let statusCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        statusCalls += 1;
        if (statusCalls === 1) {
          return new Response(
            JSON.stringify({
              error: { code: 'INTERNAL_ERROR', message: 'Server unavailable' },
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ setupComplete: true, authenticated: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderAuthRoute('/login');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check sign-in status.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(statusCalls).toBe(2);
  });

  it('renders retry button on /setup when auth status fails and refetches on click', async () => {
    const user = userEvent.setup();
    let statusCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        statusCalls += 1;
        if (statusCalls === 1) {
          return new Response(
            JSON.stringify({
              error: { code: 'INTERNAL_ERROR', message: 'Server unavailable' },
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ setupComplete: false, authenticated: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderAuthRoute('/setup');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check setup status.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(statusCalls).toBe(2);
  });
});
