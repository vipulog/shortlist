# ADR 0001: Environment-Driven Configuration

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Shortlist is a single-owner, self-hosted application. Storing LLM API keys in the database would require encryption-key management, rotation workflows, and masked read/write endpoints.

## Decision

Configure all runtime settings and secrets via environment variables loaded from the repository-root `.env` using Node.js 22's native `--env-file-if-exists` support, with no `dotenv` dependency. Centralize runtime `process.env` reads in `apps/api/src/core/config.ts`, enforced by ESLint `no-restricted-properties` (with exemptions listed in `eslint.config.js` for scripts, tests, and config files), and validate values with Zod v4 at boot.

Missing `LLM_BASE_URL`, `LLM_API_KEY`, or `LLM_MODEL` allows degraded boot (`llmConfigured: false`); `POST /api/jobs/:id/rescore` checks `404` missing job, `409` active run, `503` unconfigured LLM, and `409` zero resumes (in that order), while manual JD intake persists jobs as `'pending'` and ingestion runs skip scoring with `202`. `MAX_RESUME_BYTES` defaults to and is capped at `5242880` (matching the `resumes.byte_size` `CHECK` constraint), and `FREEHIRE_BASE_URL` / `FREEHIRE_HEALTH_URL` require `http:` or `https:` URLs. Relative `DATA_DIR` and `MIGRATIONS_DIR` paths resolve from the repository root. The CLI-only `loadMigrationConfig()` reads `MIGRATIONS_DIR`, `DATABASE_URL`, and `TEST_DATABASE_URL` directly with manual checks (bypassing Zod) and requires `--test` URLs to end in `_test`.

## Consequences

- Zero secret-encryption machinery in core v1.
- Configuration errors fail fast at startup (currently an unhandled `ZodError` before the structured logger is initialized).
- Secret values stay outside the database and are redacted from logs and `ingest_runs.errors_json`.
- Trade-offs: changing env vars requires a server restart; CLI migration config skips full Zod schema validation; and capping `MAX_RESUME_BYTES` at `5242880` rejects larger env values at boot (oversized uploads return `413` at request time) rather than migrating the database constraint.
