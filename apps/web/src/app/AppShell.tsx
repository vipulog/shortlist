import { DemoBanner } from '../demo/DemoBanner.js';
import { isDemo } from './mode.js';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, Archive, Bookmark, Columns3, Inbox, LogOut, Settings } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { ApiClientError, apiRequest } from './api-client.js';

const NAV_ITEMS = [
  { to: '/matches', label: 'Matches', icon: Inbox },
  { to: '/saved', label: 'Saved', icon: Bookmark },
  { to: '/pipeline', label: 'Pipeline', icon: Columns3 },
  { to: '/archive', label: 'Archive', icon: Archive },
  { to: '/runs', label: 'Runs', icon: Activity },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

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
    <div className="flex min-h-screen flex-col bg-canvas text-ink lg:flex-row">
      <aside className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 lg:sticky lg:top-0 lg:h-screen lg:w-[220px] lg:shrink-0 lg:flex-col lg:items-stretch lg:justify-start lg:gap-0 lg:border-r lg:border-b-0 lg:p-4">
        <div className="flex items-center lg:px-2 lg:py-1">
          <span className="text-section-title font-semibold text-ink">Shortlist</span>
        </div>

        <nav
          aria-label="Primary"
          className="order-3 flex w-full flex-wrap items-center gap-1 lg:order-none lg:mt-6 lg:flex-1 lg:flex-col lg:items-stretch"
        >
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `inline-flex items-center gap-2 rounded-md px-2.5 py-1.5 text-dense transition-colors ${
                  isActive
                    ? 'bg-accent-tint font-semibold text-accent'
                    : 'font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        {!isDemo ? (
          <div className="order-2 lg:order-none lg:mt-auto lg:border-t lg:border-border lg:pt-3">
            {signOutError ? (
              <p
                role="alert"
                className="mb-2 rounded-md border border-danger bg-danger-tint px-2.5 py-1.5 text-label text-danger whitespace-pre-wrap"
              >
                {signOutError}
              </p>
            ) : null}
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 text-dense font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 lg:justify-start lg:border-transparent"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        ) : null}
      </aside>

      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1280px] p-4 lg:p-6">
          {isDemo ? <DemoBanner /> : null}
          <Outlet />
        </div>
      </main>
    </div>
  );
}
