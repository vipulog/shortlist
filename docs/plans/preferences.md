# Plan: Search & Discovery Preferences

1. Add `apps/api/src/modules/preferences/repo.ts`, `router.ts`, and `index.ts` implementing default initialization, Zod validation, and upsert persistence.
2. Add `apps/api/tests/integration/preferences.integration.test.ts` covering missing-row default initialization, valid updates, deduplication, and `400` validation rejections.
3. Add `apps/web/src/features/preferences/PreferencesSection.tsx` and `PreferencesSection.test.tsx` covering phrase/exclusion editing, `source_type` toggles, `open_within_days`, `countries_only`, save state, and inline errors.
