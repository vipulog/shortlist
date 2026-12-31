import { Suspense, type ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { isDemo } from './mode.js';
import { AppShell } from './AppShell.js';
import { AuthGuard } from './AuthGuard.js';
import { JobsWorkspace, LoginPage, RunsPage, SettingsPage, SetupPage } from './lazyPages.js';

const authFallback = (
  <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
    <div
      role="status"
      aria-live="polite"
      className="h-64 w-full max-w-[400px] animate-pulse rounded-lg border border-border bg-surface-subtle p-6"
    >
      <span className="sr-only">Loading page…</span>
    </div>
  </main>
);

const workspaceFallback = (
  <div role="status" aria-live="polite" className="space-y-4">
    <p className="text-dense text-ink-secondary">Loading view…</p>
    <div className="h-11 animate-pulse rounded-lg border border-border bg-surface-subtle" />
    <div className="space-y-2 rounded-lg border border-border bg-surface p-4">
      <div className="h-12 animate-pulse rounded-md bg-surface-subtle" />
      <div className="h-12 animate-pulse rounded-md bg-surface-subtle" />
      <div className="h-12 animate-pulse rounded-md bg-surface-subtle" />
    </div>
  </div>
);

function withSuspense(node: ReactNode, fallback: ReactNode = workspaceFallback): ReactNode {
  return <Suspense fallback={fallback}>{node}</Suspense>;
}

const workspace: RouteObject[] = [
  { path: '/', element: <Navigate to="/matches" replace /> },
  { path: '/matches', element: withSuspense(<JobsWorkspace key="matches" view="matches" />) },
  { path: '/saved', element: withSuspense(<JobsWorkspace key="saved" view="saved" />) },
  {
    path: '/pipeline',
    element: withSuspense(<JobsWorkspace key="pipeline" view="pipeline" />),
  },
  { path: '/archive', element: withSuspense(<JobsWorkspace key="archive" view="archive" />) },
  { path: '/runs', element: withSuspense(<RunsPage />) },
  { path: '/settings', element: withSuspense(<SettingsPage />) },
  { path: '*', element: <Navigate to="/matches" replace /> },
];

export const appRoutes: RouteObject[] = isDemo
  ? [{ element: <AppShell />, children: workspace }]
  : [
      { path: '/setup', element: withSuspense(<SetupPage />, authFallback) },
      { path: '/login', element: withSuspense(<LoginPage />, authFallback) },
      { element: <AuthGuard />, children: workspace },
    ];
