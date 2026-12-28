import type { AuthMe, AuthStatus } from '@shortlist/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ApiClientError, apiRequest } from '../../app/api-client.js';

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submitting, setSubmitting] = useState(false);

  const statusQuery = useQuery({
    queryKey: ['auth', 'status'],
    queryFn: () => apiRequest<AuthStatus>('/api/auth/status'),
    retry: false,
  });

  if (statusQuery.isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
        <div
          className="h-64 w-full max-w-[400px] animate-pulse rounded-lg border border-border bg-surface-subtle"
          aria-label="Loading sign-in status"
        />
      </main>
    );
  }

  if (statusQuery.data?.authenticated) {
    return <Navigate to="/matches" replace />;
  }

  if (statusQuery.data && !statusQuery.data.setupComplete) {
    return <Navigate to="/setup" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    const nextFieldErrors: Record<string, string[]> = {};
    if (!email.trim()) {
      nextFieldErrors['email'] = ['Email is required'];
    }
    if (!password) {
      nextFieldErrors['password'] = ['Password is required'];
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      return;
    }

    setSubmitting(true);
    try {
      const user = await apiRequest<AuthMe>('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      queryClient.setQueryData(['auth', 'me'], user);
      queryClient.setQueryData<AuthStatus>(['auth', 'status'], {
        setupComplete: true,
        authenticated: true,
      });
      void navigate('/matches', { replace: true });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
        if (error.fieldErrors) {
          setFieldErrors(error.fieldErrors);
        }
      } else {
        setErrorMessage('Unable to sign in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
      <section className="w-full max-w-[400px] rounded-lg border border-border bg-surface p-6">
        <header>
          <p className="text-label font-medium text-ink-muted">Shortlist</p>
          <h1 className="mt-1 text-page-title font-semibold tracking-tight text-ink">Sign in</h1>
          <p className="mt-2 text-body text-ink-secondary">
            Enter your owner email and password to open your workspace.
          </p>
        </header>

        {statusQuery.isError ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
          >
            Could not check sign-in status. Confirm the API is running and retry.
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
          >
            {errorMessage}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="block text-label font-medium text-ink">
              Email
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1.5 block h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {fieldErrors['email']?.[0] ? (
              <p className="mt-1 text-label text-danger">{fieldErrors['email'][0]}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="login-password" className="block text-label font-medium text-ink">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1.5 block h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {fieldErrors['password']?.[0] ? (
              <p className="mt-1 text-label text-danger">{fieldErrors['password'][0]}</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-accent px-3 py-2 text-dense font-medium text-surface transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  );
}
