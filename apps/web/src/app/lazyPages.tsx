import { lazy } from 'react';

export const SetupPage = lazy(async () => ({
  default: (await import('../features/auth/SetupPage.js')).SetupPage,
}));
export const LoginPage = lazy(async () => ({
  default: (await import('../features/auth/LoginPage.js')).LoginPage,
}));
export const JobsWorkspace = lazy(async () => ({
  default: (await import('../features/jobs/index.js')).JobsWorkspace,
}));
export const RunsPage = lazy(async () => ({
  default: (await import('../features/runs/index.js')).RunsPage,
}));
export const SettingsPage = lazy(async () => ({
  default: (await import('../features/settings/SettingsPage.js')).SettingsPage,
}));
