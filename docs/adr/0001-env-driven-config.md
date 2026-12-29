# ADR 0001: Environment-Driven Configuration

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Shortlist is a single-owner, self-hosted application. Storing LLM API keys in the database would require encryption-key management, rotation workflows, and masked read/write endpoints.

## Decision

Configure all runtime settings and secrets via environment variables loaded from the repository-root `.env` using Node.js 22's native `--env-file-if-exists` support, with no `dotenv` dependency. Centralize all `process.env` reads in `apps/api/src/core/config.ts`, enforced by ESLint `no-restricted-properties`, and validate values with Zod v4 at boot.

Missing `LLM_BASE_URL`, `LLM_API_KEY`, or `LLM_MODEL` allows degraded boot (`llmConfigured: false`); scoring endpoints return `503` until configured. Relative `DATA_DIR` and `MIGRATIONS_DIR` paths resolve from the repository root.

## Consequences

- Zero secret-encryption machinery in core v1.
- Configuration errors fail fast at startup with structured messages.
- Secret values stay outside the database and are redacted from logs and `ingest_runs.errors_json`.
