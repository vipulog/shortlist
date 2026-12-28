import { Navigate, type RouteObject } from 'react-router';
import { LoginPage } from '../features/auth/LoginPage.js';
import { SetupPage } from '../features/auth/SetupPage.js';
import { JobsWorkspace } from '../features/jobs/index.js';
import { RunsPage } from '../features/runs/index.js';
import { SettingsPage } from '../features/settings/SettingsPage.js';
import { AuthGuard } from './AuthGuard.js';

export const appRoutes: RouteObject[] = [
  { path: '/setup', element: <SetupPage /> },
  { path: '/login', element: <LoginPage /> },
  {
    element: <AuthGuard />,
    children: [
      { path: '/', element: <Navigate to="/matches" replace /> },
      { path: '/matches', element: <JobsWorkspace key="matches" view="matches" /> },
      { path: '/saved', element: <JobsWorkspace key="saved" view="saved" /> },
      { path: '/pipeline', element: <JobsWorkspace key="pipeline" view="pipeline" /> },
      { path: '/archive', element: <JobsWorkspace key="archive" view="archive" /> },
      { path: '/runs', element: <RunsPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/matches" replace /> },
    ],
  },
];
