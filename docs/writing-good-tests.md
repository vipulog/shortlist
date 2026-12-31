# Writing Good Tests

Standards for unit, integration, and end-to-end tests in Shortlist. Tests are judged by the invariants they prove, not by arbitrary coverage percentages.

## Core Principles

1. **Test real boundaries, not mocks.** Use real PostgreSQL 17 for API/database invariants, real HTTP requests via Supertest against `createApp(deps)`, and a local HTTP stub server for `freehire` and LLM calls. Avoid mocking repositories or SQL queries.
2. **One behavior per test.** Name tests for the invariant or user outcome being verified, not implementation details.
3. **Deterministic and offline.** No live external network calls in unit, integration, or E2E suites. Point external base URLs to the local stub server or an unused localhost port.
4. **Reset state explicitly.** Integration tests truncate tables with `TRUNCATE ... CASCADE` between tests and refuse to run unless `TEST_DATABASE_URL` points to a database ending in `_test`.
5. **Assert the right contract.** Verify HTTP status codes, error envelope codes (`{ error: { code, message } }`), database side effects, security headers, and persisted state—not just that a call "did not throw."

## Suite Layers

- **Unit tests (`*.test.ts`, `*.test.tsx`):**
  - Pure domain logic: schema bounds, URL canonicalization, word-boundary exclusions, contact-info redaction, `%PDF-` / path traversal checks, LLM response post-validation, circuit breaker transitions, `freehire` parser guards.
  - Web component behavior: empty states, redacted preview display, `422` validation errors, `isStale` + re-score controls, summary strip navigation, and `401` handling without redirect loops.
- **Integration tests (`*.integration.test.ts`):**
  - Real PostgreSQL 17 via `vitest.integration.config.ts` (`fileParallelism: false`).
  - Integration `globalSetup` runs migrations (`runMigrations({ direction: 'up', useTestDb: true })` from `apps/api/src/cli/migrate.ts`); `tests/e2e/global-setup.ts` also runs migrations for E2E.
  - Cover concurrency races (setup `409`, single-active run lock `409`, dual-index job upsert), rollback cleanup (failed DB write unlinks staged PDF), CSRF/auth enforcement, and status transition invariants (`applied_at`, `closed_at`, `follow_up_date`, events).
- **E2E tests (`tests/e2e/**/*.spec.ts`):**
  - `pnpm test:e2e` exercises the owner build against the production Express server serving the owner build and a local provider stub.
  - `pnpm test:e2e:demo` builds the static demo and runs `demo.spec.ts` separately with no API or database. Keep its request guard active through navigation, mutations, refresh and reset. Cover changes to shared workspace behavior in both builds when applicable.
  - Never use `waitForTimeout`; use web-first assertions and accessible role/label locators.

## ESLint Enforcement

- `@vitest/eslint-plugin` recommended rules apply to `**/*.{test,integration.test}.{ts,tsx}`.
- `eslint-plugin-playwright` recommended rules apply to `tests/e2e/**/*.spec.ts`.
