# Plan: Owner Authentication

1. Add `apps/api/src/modules/auth/repo.ts` for owner creation, lookup, and SHA-256 session CRUD.
2. Add `apps/api/src/modules/auth/service.ts` implementing `@node-rs/argon2` hashing, opaque token generation, `SessionValidator`, and transactional setup (`users(id=1)` + `preferences(id=1)` + session).
3. Add `apps/api/src/modules/auth/router.ts` and `index.ts` mounting `/status`, `/setup`, `/login`, `/logout`, and `/me` with `createAuthRateLimiter` and `createRequireAuth`.
4. Add `apps/api/tests/integration/auth.integration.test.ts` verifying concurrent setup `409`, login/logout revocation, PII-free `/status`, `llmConfigured` on `/me`, CSRF origin checks, and `429` rate limiting.
5. Add `apps/web/src/features/auth/{SetupPage,LoginPage}.tsx` with unit tests verifying lock redirect and loop-free `401` handling.
