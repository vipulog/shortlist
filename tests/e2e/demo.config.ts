import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: '.',
  testMatch: 'demo.spec.ts',
  forbidOnly: Boolean(process.env['CI']),
  use: { baseURL, trace: 'retain-on-failure', serviceWorkers: 'block' },
  reporter: [['html', { open: 'never' }], ['list']],
  webServer: {
    command: 'pnpm exec vite preview --mode demo --host 127.0.0.1 --port 4174 --strictPort',
    cwd: '../../apps/web',
    url: baseURL,
    reuseExistingServer: false,
  },
});
