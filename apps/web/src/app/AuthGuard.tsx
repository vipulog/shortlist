import type { AuthStatus } from '@shortlist/contracts';
import { useQuery } from '@tanstack/react-query';
import { Navigate } from 'react-router';
import { apiRequest } from './api-client.js';
import { AppShell } from './AppShell.js';

export function AuthGuard() {
  const statusQuery = useQuery({
    queryKey: ['auth', 'status'],
    queryFn: () => apiRequest<AuthStatus>('/api/auth/status'),
    retry: false,
  });

  if (statusQuery.isPending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
        <div
          role="status"
          aria-live="polite"
          className="w-full max-w-[400px] space-y-3 rounded-lg border border-border bg-surface p-6"
        >
          <p className="text-dense text-ink-secondary">Checking session…</p>
          <div className="h-10 animate-pulse rounded-md bg-surface-subtle" />
          <div className="h-10 animate-pulse rounded-md bg-surface-subtle" />
        </div>
      </main>
    );
  }

  if (statusQuery.isError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
        <div
          role="alert"
          className="w-full max-w-[400px] rounded-lg border border-danger bg-danger-tint p-6"
        >
          <h1 className="text-section-title font-semibold text-danger">Unable to reach API</h1>
          <p className="mt-2 text-body text-danger">
            Could not verify your session status. Confirm the server is running and try again.
          </p>
          <button
            type="button"
            onClick={() => void statusQuery.refetch()}
            className="mt-4 inline-flex h-8 items-center rounded-md border border-danger/40 bg-surface px-3 text-dense font-medium text-danger transition-colors hover:bg-danger-tint"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (!statusQuery.data.setupComplete) {
    return <Navigate to="/setup" replace />;
  }

  if (!statusQuery.data.authenticated) {
    return <Navigate to="/login" replace />;
  }

  return <AppShell />;
}
