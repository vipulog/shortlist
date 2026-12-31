import { isDemo } from '../../app/mode.js';
import type { AuthMe } from '@shortlist/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiClientError, apiRequest } from '../../app/api-client.js';
import { AUTH_ME_QUERY_KEY } from '../../app/owner-tz.js';
import { PreferencesSection } from '../preferences/PreferencesSection.js';
import { ResumesSection } from '../resumes/ResumesSection.js';

function AccountSection() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: () => apiRequest<AuthMe>('/api/auth/me'),
  });

  async function handleSignOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await apiRequest<void>('/api/auth/logout', { method: 'POST' });
      queryClient.clear();
      void navigate('/login', { replace: true });
    } catch (error) {
      setSignOutError(
        error instanceof ApiClientError ? error.message : 'Could not sign out. Please try again.',
      );
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <section
      aria-labelledby="account-heading"
      className="rounded-lg border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="account-heading" className="text-section-title font-semibold text-ink">
            Account &amp; Scoring Status
          </h2>
          <p className="mt-1 text-dense text-ink-secondary">
            LLM credentials are managed via server environment variables and are never stored in the
            database or UI.
          </p>
        </div>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 text-dense font-medium text-ink hover:bg-surface-subtle disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>

      {signOutError ? (
        <div
          role="alert"
          className="mt-4 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
        >
          {signOutError}
        </div>
      ) : null}

      {meQuery.isLoading ? (
        <div
          className="mt-4 h-16 animate-pulse rounded-md bg-surface-subtle"
          aria-label="Loading account status"
        />
      ) : meQuery.isError ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
        >
          <p>Could not load account details.</p>
          <button
            type="button"
            onClick={() => void meQuery.refetch()}
            className="inline-flex h-8 items-center rounded-md border border-danger/40 bg-surface px-3 text-label font-medium text-danger hover:bg-danger-tint"
          >
            Retry
          </button>
        </div>
      ) : meQuery.data ? (
        <dl className="mt-4 grid gap-4 rounded-md border border-border bg-surface-subtle p-4 sm:grid-cols-2">
          <div>
            <dt className="text-label font-medium text-ink-secondary">Owner email</dt>
            <dd className="mt-1 text-body text-ink">{meQuery.data.email}</dd>
          </div>
          <div>
            <dt className="text-label font-medium text-ink-secondary">LLM scoring</dt>
            <dd className="mt-1">
              {meQuery.data.llmConfigured ? (
                <span className="inline-flex rounded-sm bg-positive-tint px-2 py-0.5 text-label font-medium text-positive">
                  Configured
                </span>
              ) : (
                <span className="inline-flex rounded-sm bg-warning-tint px-2 py-0.5 text-label font-medium text-warning">
                  Not configured
                </span>
              )}
            </dd>
            {!meQuery.data.llmConfigured ? (
              <p className="mt-1 text-label text-ink-secondary">
                Set LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL in your server environment to enable
                scoring.
              </p>
            ) : null}
          </div>
        </dl>
      ) : null}
    </section>
  );
}

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-page-title font-semibold text-ink">Settings</h1>
        <p className="mt-1 text-body text-ink-secondary">
          {isDemo
            ? 'Explore Alex Morgan’s sample resumes and search preferences. Settings are read-only in this demo.'
            : 'Manage your resumes, discovery preferences, and account session.'}
        </p>
      </header>

      <ResumesSection />

      <PreferencesSection />

      {!isDemo ? <AccountSection /> : null}
    </div>
  );
}
