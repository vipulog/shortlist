# Ingestion Spec

## Scope

Discovery runs against `freehire`'s `/api/v1/agent/jobs/search` endpoint, single-active run locking, async execution with graceful shutdown, newest-first LLM scoring drain, and boot recovery of interrupted runs.

## Requirements

- **Provider request contract:** Query `GET ${FREEHIRE_BASE_URL}/agent/jobs/search` with `description_format=text`, `q`, `countries` (never combined with `regions`), `countries_only=true` only when enabled, `posting_language=en` (trade-off: ~5% fewer results vs unfiltered), repeated `source_type` params, `open_within_days`, `reality=fresh`, per-call `limit` (`1..100`), and `offset`. When `q` is non-empty, send `q_fields=title` and omit `sort`/`order` for relevance-ordered title matches; fall back to `sort=posted_at&order=desc` only when `q` is blank. Omit `is_tech`, `experience_include_unspecified`, and `seniority_include_unspecified`. Send `User-Agent: ${FREEHIRE_USER_AGENT}`.
- **Fetch cap & fair slicing:** Bound discovery across up to `MAX_PAGES_PER_PHRASE` (default `3`, `1..10`) passes and `MAX_FETCHED_PER_RUN` (default `500`, `1..5000`) total fetched jobs. On pass 0, allocate `limit = clamp(floor(cap / phrases.length) + remainder, 1, 100)` across every phrase (`remainder` is `1` for the first `cap % phrases.length` phrases, else `0`) so no phrase starves; subsequent passes request `min(100, remaining)` for non-exhausted phrases while budget remains. Reaching the cap keeps the run `'completed'` with zero error entries.
- **Rate pacing & Retry-After:** Pace all outbound `freehire` requests (pages, phrases, retries, shared client runs) at `<= 2 req/s` (`>= 500ms` start-to-start), with a `20s` per-request timeout (combined with shutdown via `AbortSignal.any`). Retry HTTP `429` up to 2 times (3 attempts total). Cap `Retry-After` waits at `30s`. Never crawl `/api/v1/go/`.
- **Silent-drop guard:** Parse `meta.ignored_params` accepting both strings and `{ param: string }` objects, tolerating `null` or omission on both `meta.ignored_params` and `meta.ignored_values`. If either is non-empty, `FreehireIgnoredParamsError` aborts remaining phrases immediately; both `FreehireIgnoredParamsError` and shutdown aborts skip LLM scoring and set `deferredBacklog` to eligible remaining jobs (`'pending'`, or `'pending'` + `'failed'` for `retry_failed`).
- **Mapping & exclusions:** Treat blank, malformed, relative, or non-`http:`/`https:` `item.url` values as `canonicalUrl: null` rather than aborting the page (manual input canonicalization remains strict). Map `item.public_slug` (not `item.external_id`) to `externalId`, and `item.source` to `upstreamSource`. Resolve relative `apply_url` values against `new URL(FREEHIRE_BASE_URL).origin` and map invalid or non-`http:`/`https:` values to `null`. Apply whole-word `excludedTitleWords` filtering and track `droppedExcluded` (production injects Unicode boundary matching from `jobs/exclusions.ts`, where `_` is a separator; the fallback `defaultIsTitleExcluded` in `ingestion/service.ts` uses ASCII `[^A-Za-z0-9_]`).
- **Single-active run lock:** Enforce concurrency via the `ingest_runs_single_active` partial unique index, returning `202 { runId }` or `409 Conflict`.
- **Run triggers:**
  - `POST /api/ingest/runs` (`trigger = 'manual'`): filters out blank phrases (if the resulting list is `[]`, skips fetching with `fetchCapped: false` and no error while still draining `'pending'`), fetches phrases, upserts non-excluded jobs, and drains only `'pending'` jobs newest-first up to `MAX_JOBS_SCORED_PER_RUN`.
  - `POST /api/ingest/runs/retry-failed` (`trigger = 'retry_failed'`): skips fetching and drains both `'pending'` and `'failed'` jobs newest-first up to `MAX_JOBS_SCORED_PER_RUN`.
- **Preferences dependency:** `IngestionServiceDeps.getPreferences` returns `Omit<PreferencesDto, 'runLimits'>`.
- **Lifecycle & recovery:** Wrap detached execution in `try/catch/finally` attempting to persist a terminal status (`completed`, `partial`, or `failed`; logging finalization errors, leaving the row `'running'` until boot sweep) and respecting an `AbortController` shutdown signal.
  - `completed`: no errors, no fatal/shutdown abort, and `failedScoring === 0` (hitting `MAX_FETCHED_PER_RUN` stays `completed`).
  - `partial`: at least one fetch, insert, or score succeeded alongside errors or `failedScoring > 0`.
  - `failed`: fatal guard, network, or breaker abort before any work succeeded.
- **Boot sweep:** Export `sweepInterruptedRuns(pool)` updating only `ingest_runs` rows with `status = 'running'` to `status = 'failed'`, `finished_at = now()`, appending `'interrupted_by_restart'` to `errors_json` (preserving prior errors, bypassing the 50-entry cap); never modify `'pending'` jobs.
- **Audit fields:** Return `id`, `trigger`, `status`, `phrases`, `counts` (`fetched`, `droppedExcluded`, `deduped`, `inserted`, `scored`, `failedScoring`, `deferredBacklog`), persisted `fetchCapped` (`true` when a `manual` run hits `MAX_FETCHED_PER_RUN`), `providerRequests`, `llmCalls`, `llmInputTokens`, `llmOutputTokens`, secret-redacted `errors`, `startedAt`, and `finishedAt`. Cap stored error entries at `50`, each truncated to 400 chars after redaction; when additional errors are dropped (including overflow reported by scoring), append a single 51st sentinel entry (`... (N additional errors truncated)`) without double-appending between progress persistence and finalization.

## API Contract

Mount static `/runs/retry-failed` before `/runs/:id` (under `/api/ingest`):

- `POST /api/ingest/runs` -> `202 { runId }` or `409`
- `POST /api/ingest/runs/retry-failed` -> `202 { runId }` or `409`
- `GET /api/ingest/runs` -> `200 IngestRunDto[]` (latest 50, ordered `started_at DESC, id DESC`; no `limit` query param)
- `GET /api/ingest/runs/:id` -> `200 IngestRunDto`, `400` invalid UUID, `404` missing run
