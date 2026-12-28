# Runs UI Spec

## Scope

Discovery and retry run history view (`/runs`) displaying active progress, stage counts, LLM token usage, and secret-redacted error excerpts.

## Requirements

- **Actions:** Provide `Run Search` (`POST /api/ingest/runs`) and `Retry failed scoring` (`POST /api/ingest/runs/retry-failed`) buttons. Disable both while any run has `status === 'running'`, and display inline conflict or request errors clearly.
- **Polling:** Poll `GET /api/ingest/runs` every `2s` while any run has `status === 'running'`. Stop polling once all runs reach a terminal status (`completed`, `partial`, `failed`) and invalidate `['jobs']`, `['summary']`, and `['runs']`.
- **Run history table:** Render counts (`fetched`, `droppedExcluded`, `deduped`, `inserted`, `scored`, `failedScoring`, `deferredBacklog`), LLM call and token totals (`llmInputTokens`, `llmOutputTokens`), trigger, status badge, timestamps, and plain-text redacted error excerpts. Use `tabular-nums` on all numeric cells and dates.
- **States & styling:** Follow `DESIGN.md` tokens (`--color-canvas`, `--color-surface`, `--color-surface-subtle`, `--color-border`, semantic tint badges, hairline borders, no zebra striping). Provide calm empty, loading skeleton, and inline error states with retry.
- **Safety:** Render all error excerpts and phrase strings as plain text (`whitespace-pre-wrap`); never use `dangerouslySetInnerHTML`.
