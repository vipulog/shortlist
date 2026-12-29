# ADR 0004: `freehire` Agent Search Integration

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Job discovery needs structured employer/ATS postings without brittle scraping, anti-bot workarounds, or self-hosting search infrastructure.

## Decision

Integrate with `freehire`'s `GET /api/v1/agent/jobs/search?description_format=text` endpoint for personal, non-commercial use. Key behaviors:

- Store `item.public_slug` as `jobs.external_id` and keep `item.source` as `upstream_source`.
- Treat empty `url` strings as `canonical_url = NULL` and resolve relative `apply_url` values against `FREEHIRE_BASE_URL` origin without crawling `/api/v1/go/`.
- Keep `source_type` user-toggleable (default `ats,company`), default `posting_language=en`, `reality=fresh`, `open_within_days=14`, and `countries_only=false`. When `q` is non-empty, send `q_fields=title` and omit `sort`/`order` so `freehire` returns relevance-ordered title matches (falling back to `sort=posted_at&order=desc` only for direct client/helper calls with blank `q`; ingestion runs filter out blank phrases before calling the client).
- Bound each run by `MAX_PAGES_PER_PHRASE=3` and `MAX_FETCHED_PER_RUN=500` (exposed to the UI via `preferences.runLimits`). Pass 0 allocates `limit = clamp(floor(cap / phrases.length), 1, 100)` across every phrase (spreading the `+1` remainder across the first phrases) so no phrase starves; subsequent pages run only while fetch budget remains. Reaching the cap keeps the run `'completed'` (never pushed into `errors_json`), persists `ingest_runs.fetch_capped = true`, and surfaces a neutral info note in Runs without recomputing against later env-limit changes.
- Parse `meta.ignored_params` accepting both strings and `{ param: string }` objects (tolerating `null` and optional extra fields). Abort remaining phrases immediately if `meta.ignored_params` or `meta.ignored_values` is non-empty so query drift never causes silent drops.
- Rate-limit outbound pagination to `<= 2 req/s` and cap `Retry-After` waits at `30s`.

## Consequences

- No silent parameter ignoring or tracking-parameter duplication.
- Manual JD paste remains available as a full fallback during upstream outages.
