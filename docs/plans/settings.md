# Plan: Settings Page

1. Implement `apps/web/src/features/settings/SettingsPage.tsx` composing `ResumesSection`, `PreferencesSection`, read-only account/`llmConfigured` status from `['auth', 'me']`, and sign-out action.
2. Add `apps/web/src/features/settings/SettingsPage.test.tsx` verifying section composition, degraded `llmConfigured: false` banner, and sign-out clearing session cache and navigating to `/login`.
