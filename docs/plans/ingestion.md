# Ingestion Plan

1. Implement `apps/api/src/modules/ingestion/freehire.ts` with request parameter rules, `User-Agent`, `<= 2 req/s` pagination pacing, `30s`-capped `Retry-After` handling, `meta.ignored_*` abort guard, `public_slug` / `upstreamSource` / `url: ""` / origin-resolved `apply_url` mapping, and injectable sleep/clock.
2. Add `apps/api/tests/fixtures/freehire-search.json` and unit tests in `apps/api/src/modules/ingestion/freehire.test.ts`.
3. Implement `apps/api/src/modules/ingestion/service.ts` with `ingest_runs` persistence, `23505` single-active lock, detached `try/catch/finally` runner with `AbortController`, whole-word exclusions, terminal status matrix, `sweepInterruptedRuns(pool)`, and typed DI callbacks matching upstream module exports.
4. Implement `apps/api/src/modules/ingestion/router.ts` (static `/runs/retry-failed` before `/runs/:id`) and `apps/api/src/modules/ingestion/index.ts`.
5. Add `apps/api/tests/integration/ingestion.integration.test.ts` covering `202`/`409` lock, `meta.ignored_params` early abort, `MAX_PAGES_PER_PHRASE`, newest-first scoring cap, `paused_circuit_open`, `retry-failed` draining `'pending'` and `'failed'`, zero-resume note, and `sweepInterruptedRuns` leaving `'pending'` jobs untouched.
6. Add `apps/api/src/cli/smoke-live.ts` validating `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` and running a manual live probe (`>= 2` requests, redacted output).
