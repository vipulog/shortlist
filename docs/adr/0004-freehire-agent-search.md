# ADR 0004: `freehire` Agent Search Integration

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Job discovery needs structured employer/ATS postings without brittle scraping, anti-bot workarounds, or self-hosting search infrastructure.

## Decision

Integrate with `freehire`'s `GET /api/v1/agent/jobs/search?description_format=text` endpoint for personal, non-commercial use. Key behaviors:

- Store `item.public_slug` as `jobs.external_id` and keep `item.source` as `upstream_source`.
- Treat empty `url` strings as `canonical_url = NULL` and resolve relative `apply_url` values against `FREEHIRE_BASE_URL` origin without crawling `/api/v1/go/`.
- Keep `source_type` user-toggleable. When `q` is non-empty, send `q_fields=title` and omit `sort`/`order` so `freehire` returns relevance-ordered title matches (falling back to `sort=posted_at&order=desc` only for direct client/helper calls with blank `q`; ingestion runs filter out blank phrases before calling the client). See [`docs/specs/ingestion.md`](../specs/ingestion.md) and [`docs/specs/preferences.md`](../specs/preferences.md) for live query defaults, parameter formulas, and runtime caps.
- Fair-slice pass 0 across every phrase so no phrase starves, and fetch subsequent pages only while budget remains. Reaching the cap adds no error and does not prevent `'completed'` status (errors, scoring failures, or aborts still yield `'partial'` or `'failed'`), persists `ingest_runs.fetch_capped = true`, and surfaces a neutral info note in Runs without recomputing against later env-limit changes.
- Parse `meta.ignored_params` accepting both strings and `{ param: string }` objects (tolerating `null` and optional extra fields). If `meta.ignored_params` or `meta.ignored_values` is non-empty, `FreehireIgnoredParamsError` aborts remaining phrases and skips LLM scoring (leaving eligible remaining jobs in `deferredBacklog`) so query drift never causes silent drops.
- Pace outbound requests and cap `Retry-After` waits (exact rate and timeout limits in [`docs/specs/ingestion.md`](../specs/ingestion.md)).

## Consequences

- No silent parameter ignoring or tracking-parameter duplication.
- Manual JD paste remains available as a full fallback during upstream outages.
- Trade-offs: relies on a third-party API (`freehire`); aborting on non-empty `ignored_params`/`ignored_values` sacrifices partial recall to prevent silent drops; `posting_language=en` drops roughly 5% of non-English or untagged postings; and fetch caps can miss deeper matches.
