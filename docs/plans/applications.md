# Applications Plan

1. Add `apps/api/src/modules/applications/repo.ts`, `service.ts`, `router.ts`, and `index.ts` exposing `patchApplication`, `getViewsSummary`, `createApplicationsRouter`, and `createViewsRouter`.
2. Add `apps/api/tests/integration/applications.integration.test.ts` verifying unrestricted jumps, `applied_at` preservation, `closed_at` set/preserve/clear, `follow_up_date` clearing on Archive, `chosenResumeId` validation and label snapshot, event rules (including no event on scratchpad-only edits), dismissed persistence across re-upserts, and `OWNER_TZ` overdue boundary calculation.
3. Run formatting, lint, typecheck, unit tests, integration tests against `shortlist_jobs_test`, and build after each atomic change.
