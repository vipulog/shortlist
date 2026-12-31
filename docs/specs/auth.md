# Spec: Owner Authentication

The following describes the owner build. See [interactive demo](demo-mode.md) for the separate static build and its supported actions.

## Goal

Protect the single-owner Shortlist workspace with one-time setup, password login, PostgreSQL-backed cookie sessions, and immediate logout revocation.

## Requirements

- **Single owner:** Account creation is locked to `users(id = 1)`. Creating `users(id = 1)` and default `preferences(id = 1)` happens in one database transaction; concurrent or repeat setup returns `409 CONFLICT`.
- **Passwords:** Hash and verify with `@node-rs/argon2`. Normalize email to lowercase on write and lookup (`/setup` and `/login` accept a trimmed valid email, max 320 chars). Setup password length is `8..128` characters. Login password length is `1..128` characters.
- **Sessions:** Opaque random 32-byte base64url tokens stored as SHA-256 hex hashes in `sessions` with a 30-day absolute expiry.
- **Cookie:** `shortlist_session` with `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000`, and `Secure` gated by `COOKIE_SECURE`.
- **Endpoints (`/api/auth`):**
  - `GET /status` (public, PII-free): returns `{ setupComplete, authenticated }`.
  - `POST /setup` (public, shared `/setup` + `/login` rate limit of 10/15m): creates owner + default preferences + session, sets cookie, returns `201` `{ userId, email, llmConfigured, ownerTz }`, `400` on invalid payload, `403` on CSRF rejection, `409` if already initialized, or `429` when rate-limited.
  - `POST /login` (public, shared `/setup` + `/login` rate limit of 10/15m): verifies credentials, prunes expired sessions, creates session, sets cookie, returns `200` `{ userId, email, llmConfigured, ownerTz }`, `400` on invalid payload, `401` on invalid credentials, `403` on CSRF rejection, or `429` when rate-limited.
  - `POST /logout` (protected): deletes session row, clears cookie, returns `204` (`403` on CSRF rejection).
  - `GET /me` (protected): returns `200` `{ userId, email, llmConfigured, ownerTz }`.
  - `ownerTz` (the configured `OWNER_TZ` IANA timezone) is included only on authenticated `AuthMe` responses (`/setup`, `/login`, `/me`) and is never exposed on public `/status`.
- **Frontend (`/setup`, `/login`):**
  - `/setup` redirects to `/login` once `setupComplete` is true; `/login` redirects to `/setup` when `!setupComplete`. Both `/login` and `/setup` redirect to `/matches` when `authenticated`. Protected routes redirect to `/setup` when `!setupComplete` and to `/login` when `!authenticated`.
  - Both forms show inline validation errors, handle `429`/`409`/`401` envelopes cleanly, and never trigger `401 -> /login` redirect loops on `/api/auth/me`, `/api/auth/status`, or `/api/auth/login`.
  - **Query caching & retries:** Global TanStack Query retries use `shouldRetryQuery` (`apps/web/src/app/owner-tz.ts`), which skips retries on `401`/`403` `ApiClientError` responses and retries other failures once (`failureCount < 1`). `useOwnerTz()` caches `GET /api/auth/me` (`['auth', 'me']`) with `staleTime: 5 min` (`AUTH_ME_STALE_TIME_MS`), while `SettingsPage` queries the same key with the default `staleTime: 0` so visiting `/settings` refreshes `llmConfigured`.

In production, set `APP_ORIGINS` explicitly to comma-separated browser origins in canonical form (no paths, trailing slashes, credentials, wildcards or default ports). Use only HTTPS with `COOKIE_SECURE=true` or only HTTP on localhost, 127.0.0.1 or [::1] with `COOKIE_SECURE=false`. The server rejects missing or inconsistent settings at startup. See [self-hosting](self-hosting.md).
