# ADR 0003: PostgreSQL-Backed Cookie Sessions

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Shortlist protects a single owner's resumes, job notes, and API-key-backed scoring actions. Stateless JWTs cannot be revoked immediately on logout without a database lookup.

## Decision

Use opaque random session tokens stored as SHA-256 hashes in the PostgreSQL `sessions` table with a 30-day absolute expiry, delivered via the `shortlist_session` `HttpOnly`, `SameSite=Lax` cookie (`Secure` gated by `COOKIE_SECURE`). Hash passwords with `@node-rs/argon2`.

Lock account creation permanently to `users(id = 1)` via `CHECK (id = 1)` and guard every non-public mount and route with `createRequireAuth` backed by the `SessionValidator` callback type in `apps/api/src/core/http.ts` (applied per mount so unknown `/api/*` paths still return `404`; `createMatchingRouter` shares `/api/jobs`'s `requireAuth` mount, and `/logout` and `/me` are self-enforced in `createAuthRouter`). Protect state-changing routes (including `/setup` and `/login`) by rejecting `Sec-Fetch-Site: cross-site` and, when `Origin` is present, requiring an exact match against `APP_ORIGINS` (rejecting `Origin: null`). When `Origin` is absent, requests without `Sec-Fetch-Site: cross-site` are allowed (supporting headerless local/CLI clients and non-cross-site browser requests where `Origin` is omitted). Rate-limit public `/setup` and `/login` routes via `express-rate-limit` (thresholds in [`docs/specs/auth.md`](../specs/auth.md)).

## Consequences

- Logout deletes the session row immediately (`204`).
- Concurrent first-run `/setup` requests safely yield one `201` and one `409`.
- Session validation stays decoupled from `core/` via the single `SessionValidator` callback type (`(token) => Promise<AuthenticatedUser | null>`).
- Trade-offs: every authenticated request hits PostgreSQL; `CHECK (id = 1)` blocks multi-user evolution without a schema migration; omitted-`Origin` CSRF handling relies on `Sec-Fetch-Site` (allowing headerless non-browser clients); and the 30-day absolute expiry does not slide on activity.
