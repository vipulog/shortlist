import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell.js';

function renderShell(initialEntry = '/matches') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(['jobs', 'matches'], { items: [] });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/matches" element={<div>Matches content</div>} />
            <Route path="/saved" element={<div>Saved content</div>} />
            <Route path="/pipeline" element={<div>Pipeline content</div>} />
            <Route path="/archive" element={<div>Archive content</div>} />
            <Route path="/runs" element={<div>Runs content</div>} />
            <Route path="/settings" element={<div>Settings content</div>} />
          </Route>
          <Route path="/login" element={<div>Login View</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { ...view, queryClient };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AppShell', () => {
  it('renders primary navigation and highlights the active route', () => {
    renderShell('/saved');

    const savedLink = screen.getByRole('link', { name: 'Saved' });
    expect(savedLink).toHaveAttribute('aria-current', 'page');
    expect(savedLink).toHaveClass('bg-accent-tint', 'font-semibold', 'text-accent');

    const matchesLink = screen.getByRole('link', { name: 'Matches' });
    expect(matchesLink).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Saved content')).toBeInTheDocument();
  });

  it('signs out via POST /api/auth/logout, clears query cache, and navigates to /login', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const { queryClient } = renderShell('/matches');
    expect(queryClient.getQueryData(['jobs', 'matches'])).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('Login View')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(queryClient.getQueryData(['jobs', 'matches'])).toBeUndefined();
  });

  it('shows an error alert and preserves cache when logout fails', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Logout failed' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    const { queryClient } = renderShell('/matches');

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Logout failed');
    expect(queryClient.getQueryData(['jobs', 'matches'])).toBeDefined();
    expect(screen.getByText('Matches content')).toBeInTheDocument();
  });
});
