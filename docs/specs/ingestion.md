# Ingestion Spec

## Scope

Discovery runs against `freehire`'s `/api/v1/agent/jobs/search` endpoint, single-active run locking, async execution with graceful shutdown, newest-first LLM scoring drain, and boot recovery of interrupted runs.

## Requirements

- **Provider request contract:** Query `GET ${FREEHIRE_BASE_URL}/agent/jobs/search` with `description_format=text`, `q`, `countries` (never combined with `regions`), `countries_only=true` only when enabled, `posting_language=en` (trade-off: ~5% fewer results vs unfiltered), repeated `source_type` params, `open_within_days`, `reality=fresh`, `sort=posted_at&order=desc`, `limit=100`, and `offset` capped at `MAX_PAGES_PER_PHRASE` pages. Omit `is_tech`, `experience_include_unspecified`, and `seniority_include_unspecified`. Send `User-Agent: ${FREEHIRE_USER_AGENT}`.
- **Rate pacing & Retry-After:** Pace paginated requests at `<= 2 req/s` (`>= 500ms` gap). Cap `Retry-After` waits at `30s`. Never crawl `/api/v1/go/`.
- **Silent-drop guard:** Abort remaining phrases immediately if `meta.ignored_params` or `meta.ignored_values` is non-empty.
- **Mapping & exclusions:** Treat `url: ""` as `canonicalUrl: null`. Map `item.public_slug` (not `item.external_id`) to `externalId`, and `item.source` to `upstreamSource`. Resolve relative `apply_url` values against `new URL(FREEHIRE_BASE_URL).origin`. Apply whole-word `excludedTitleWords` filtering and track `droppedExcluded`.
- **Single-active run lock:** Enforce concurrency via the `ingest_runs_single_active` partial unique index, returning `202 { runId }` or `409 Conflict`.
- **Run triggers:**
  - `POST /api/ingest/runs` (`trigger = 'manual'`): fetches phrases, upserts non-excluded jobs, and drains only `'pending'` jobs newest-first up to `MAX_JOBS_SCORED_PER_RUN`.
  - `POST /api/ingest/runs/retry-failed` (`trigger = 'retry_failed'`): skips fetching and drains both `'pending'` and `'failed'` jobs newest-first up to `MAX_JOBS_SCORED_PER_RUN`.
- **Lifecycle & recovery:** Wrap detached execution in `try/catch/finally` guaranteeing a terminal status (`completed`, `partial`, or `failed`) and respecting an `AbortController` shutdown signal.
  - `completed`: no errors and `failedScoring === 0`.
  - `partial`: at least one fetch, insert, or score succeeded alongside errors or `failedScoring > 0`.
  - `failed`: fatal guard, network, or breaker abort before any work succeeded.
- **Boot sweep:** Export `sweepInterruptedRuns(pool)` marking only `ingest_runs` rows with `status = 'running'` as `'failed'` with `'interrupted_by_restart'`; never modify `'pending'` jobs.
- **Audit fields:** Track `counts` (`fetched`, `droppedExcluded`, `deduped`, `inserted`, `scored`, `failedScoring`, `deferredBacklog`), `providerRequests`, `llmCalls`, `llmInputTokens`, `llmOutputTokens`, and secret-redacted `errors`.

## API Contract

Mount static `/runs/retry-failed` before `/runs/:id` (under `/api/ingest`):

- `POST /api/ingest/runs` -> `202 { runId }` or `409`
- `POST /api/ingest/runs/retry-failed` -> `202 { runId }` or `409`
- `GET /api/ingest/runs` -> `200 IngestRunDto[]`
- `GET /api/ingest/runs/:id` -> `200 IngestRunDto`, `400` invalid UUID, `404` missing run
