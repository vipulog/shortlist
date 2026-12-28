# Spec: Owner Authentication

## Goal

Protect the single-owner Shortlist workspace with one-time setup, password login, PostgreSQL-backed cookie sessions, and immediate logout revocation.

## Requirements

- **Single owner:** Account creation is locked to `users(id = 1)`. Creating `users(id = 1)` and default `preferences(id = 1)` happens in one database transaction; concurrent or repeat setup returns `409 CONFLICT`.
- **Passwords:** Hash and verify with `@node-rs/argon2`. Normalize email to lowercase on write and lookup. Setup password length is `8..128` characters.
- **Sessions:** Opaque random 32-byte base64url tokens stored as SHA-256 hex hashes in `sessions` with a 30-day absolute expiry.
- **Cookie:** `shortlist_session` with `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000`, and `Secure` gated by `COOKIE_SECURE`.
- **Endpoints (`/api/auth`):**
  - `GET /status` (public, PII-free): returns `{ setupComplete, authenticated }`.
  - `POST /setup` (public, rate-limited 10/15m): creates owner + default preferences + session, sets cookie, returns `201` `{ userId, email, llmConfigured }`, or `409` if already initialized.
  - `POST /login` (public, rate-limited 10/15m): verifies credentials, creates session, sets cookie, returns `200` `{ userId, email, llmConfigured }`, or `401`.
  - `POST /logout` (protected): deletes session row, clears cookie, returns `204`.
  - `GET /me` (protected): returns `200` `{ userId, email, llmConfigured }`.
- **Frontend (`/setup`, `/login`):**
  - `/setup` redirects to `/login` once `setupComplete` is true.
  - Both forms show inline validation errors, handle `429`/`409`/`401` envelopes cleanly, and never trigger `401 -> /login` redirect loops on `/api/auth/me`, `/api/auth/status`, or `/api/auth/login`.
