# Jobs Plan

1. Add `apps/api/src/modules/jobs/canonicalize.ts` and `exclusions.ts` with unit tests (`canonicalize.test.ts`).
2. Add `apps/api/src/modules/jobs/repo.ts`, `service.ts`, `router.ts`, and `index.ts` covering dual-index savepoint upsert, listing without `jdText`, detail retrieval, manual intake, and scoring helpers.
3. Add `apps/api/tests/integration/jobs.integration.test.ts` verifying upsert races, multiple `NULL` `canonical_url` rows, frozen `jd_text`, whole-word exclusions vs. manual bypass, filtering/sorting/staleness, and `400`/`404` handling.
4. Build `apps/web/src/features/jobs/` (`format.ts`, `SummaryStrip.tsx`, `PasteJdModal.tsx`, `JobDetailDrawer.tsx`, `JobsWorkspace.tsx`) following `DESIGN.md` tokens, and add `JobsWorkspace.test.tsx`.
5. Run formatting, lint, typecheck, unit tests, integration tests against `shortlist_jobs_test`, and build after each atomic change.
