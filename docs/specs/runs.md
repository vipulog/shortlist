# Runs UI Spec

The following describes the owner build. See [interactive demo](demo-mode.md) for the separate static build and its supported actions.

## Scope

Discovery and retry run history view (`/runs`) displaying active progress, stage counts, LLM token usage, and secret-redacted error excerpts.

## Requirements

- **Actions:** Provide `Run Search` (`POST /api/ingest/runs`) and `Retry failed scoring` (`POST /api/ingest/runs/retry-failed`) buttons. Disable run action buttons while any run has `status === 'running'` or while a start/retry request is in flight, and display inline conflict or request errors clearly.
- **Config summary strip:** When `GET /api/preferences` resolves, render a structured `<dl>` bar showing `Phrases` (count), `Sources` (labeled `ATS`, `Company`, `Aggregators`), `Window` (days), and `Run cap` (`{maxFetchedPerRun} fetch / {maxJobsScoredPerRun} score`), paired with an `Edit settings` link to `/settings`. Stack the four fields on narrow screens so the cap stays readable. When `GET /api/preferences` fails, render an inline `role="alert"` danger-tint banner with the error message, a `Retry` button that refetches preferences, and an `Edit settings` link to `/settings`.
- **Polling:** Poll `GET /api/ingest/runs` every `2s` while any run has `status === 'running'`. Stop polling once all runs reach a terminal status (`completed`, `partial`, `failed`) and invalidate `['jobs']`, `['summary']`, and `['runs']`.
- **Run history table:** Render the latest 50 runs returned by the API without pagination, showing counts (`fetched`, `droppedExcluded`, `deduped`, `inserted`, `scored`, `failedScoring`, `deferredBacklog`), LLM call and token totals (`llmCalls`, `llmInputTokens`, `llmOutputTokens`), trigger, status badge, timestamps formatted in `AuthMe.ownerTz` (browser locale timezone fallback until loaded), and plain-text redacted error excerpts. Exclude any trailing truncation sentinel (via `splitTruncationSentinel`) from the `Errors (N)` heading count (showing `Errors` with no `(0)` if only a sentinel exists) and render the sentinel as a muted non-mono footer outside the error list. Use `tabular-nums` on all numeric cells and dates.
- **Cap-reached notice:** When a run has persisted `fetchCapped === true` (set for `manual` runs when `counts.fetched >= maxFetchedPerRun` at execution time; `false` for `retry_failed` and pre-migration runs), show a neutral info-tint badge (`Fetch cap reached`, or `Fetch cap reached — more matches available` when any `providerRequests` entry with numeric `returned` and `total` has `offset` (default `0`) `+ returned < total`). Do not recompute capping against current `runLimits.maxFetchedPerRun`. Never style fetch caps as errors.
- **States & styling:** Follow `DESIGN.md` tokens and semantic tints (hairline borders, no zebra striping). Error sub-rows follow run severity (`danger` for `failed` runs; `warning` for `partial` or in-progress runs). Provide calm empty, loading skeleton, and inline error states with retry.
- **Safety:** Render all error excerpts and phrase strings as plain text (preserving line breaks); never use `dangerouslySetInnerHTML`.
