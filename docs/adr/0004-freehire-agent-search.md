# ADR 0004: `freehire` Agent Search Integration

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Job discovery needs structured employer/ATS postings without brittle scraping, anti-bot workarounds, or self-hosting search infrastructure.

## Decision

Integrate with `freehire`'s `GET /api/v1/agent/jobs/search?description_format=text` endpoint for personal, non-commercial use. Key behaviors:

- Store `item.public_slug` as `jobs.external_id` and keep `item.source` as `upstream_source`.
- Treat empty `url` strings as `canonical_url = NULL` and resolve relative `apply_url` values against `FREEHIRE_BASE_URL` origin without crawling `/api/v1/go/`.
- Keep `source_type` user-toggleable (default `ats,company`), default `posting_language=en`, `reality=fresh`, `sort=posted_at&order=desc`, `open_within_days=14`, `countries_only=false`, and cap pagination at `MAX_PAGES_PER_PHRASE=3`.
- Abort remaining phrases immediately if `meta.ignored_params` or `meta.ignored_values` is non-empty so query drift never causes silent drops.
- Rate-limit outbound pagination to `<= 2 req/s` and cap `Retry-After` waits at `30s`.

## Consequences

- No silent parameter ignoring or tracking-parameter duplication.
- Manual JD paste remains available as a full fallback during upstream outages.
