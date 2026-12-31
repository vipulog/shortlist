import { lazy } from 'react';

// Mark the auth loaders as pure so Vite can omit their chunks from the static demo.
export const SetupPage = /* @__PURE__ */ lazy(async () => ({
  default: (await import('../features/auth/SetupPage.js')).SetupPage,
}));
export const LoginPage = /* @__PURE__ */ lazy(async () => ({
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
