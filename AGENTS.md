# AGENTS.md

Concise engineering rules for coding agents working in Shortlist.

## Project Orientation

- **Product & UI:** [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md)
- **Setup & ops:** [README.md](README.md)
- **Testing standards:** [docs/writing-good-tests.md](docs/writing-good-tests.md)
- **Commands:** Defined in [package.json](package.json)
- **Source-of-truth order** (when docs conflict, higher wins):
  1. Code, `packages/contracts/`, `eslint.config.js`, and `package.json` (enforced behavior, boundaries, and commands)
  2. [docs/adr/](docs/adr/) — durable architectural decisions and trade-offs
  3. [docs/specs/](docs/specs/) — living per-feature behavior, contracts, and invariants
  4. [docs/plans/](docs/plans/) — point-in-time implementation checklists (historical; do not retroactively rewrite after later changes)

## Feature Development Cycle

1. **Spec & plan:** Read matching `docs/adr/` and `docs/specs/` first. For a new feature, add one focused `docs/specs/<feature>.md` (behavior, contracts, edge cases) and `docs/plans/<feature>.md` (ordered steps). For changes to an existing feature, update its spec and add a new change-scoped `docs/plans/<change>.md` only for multi-step work.
2. **Implement:** Update `packages/contracts/` first for API/DTO changes, then `apps/api/` and `apps/web/`, respecting module boundaries, [DESIGN.md](DESIGN.md), and frontend reuse rules. Add schema changes as new migrations under `apps/api/migrations/`; never edit an applied migration.
3. **Test:** Follow [docs/writing-good-tests.md](docs/writing-good-tests.md) — unit tests for pure logic and UI states, integration tests against a `_test` database for DB/concurrency/auth/rollback invariants, and offline Playwright E2E tests (`tests/e2e/`) for user-facing flow changes.
4. **Update durable docs:** Sync `docs/specs/<feature>.md` if implementation changed behavior or edge cases. Add or supersede a numbered ADR in `docs/adr/` when an architectural decision changes.
5. **Verify & commit:** Run the checks under **Git & Verification Discipline**, then make atomic commits.

## Architecture & Module Boundaries

- Monorepo layout:
  - `packages/contracts`: Zero-I/O, browser-safe Zod schemas, enums, and error envelopes (no Node, DB, or HTTP server imports).
  - `apps/api`: Express + PostgreSQL. One-way layers: `app.ts` / `cli` -> `modules` -> `core`.
    - `core/` must never import `modules/`.
    - Read runtime `process.env` only in `apps/api/src/core/config.ts` (exceptions live in `eslint.config.js`).
    - Import other API modules only through their public `index.ts` and keep the DAG acyclic (`auth` standalone; `resumes`, `preferences`, `jobs`, `applications` never import `matching` or `ingestion`; `matching` never imports `ingestion` — enforced in `eslint.config.js`; register any new API module there).
  - `apps/web`: React + Vite + Tailwind CSS. Must not import server-only packages or `apps/api`.
- Build `@shortlist/contracts` before running package-level lint, typecheck, or tests (root scripts already handle this).

## Security & Secrets

- Never read `.env` or `.env.*` secret files; `.env.example` is safe to inspect and edit.
- Never print, log, or commit secrets, tokens, or API keys. Redact secrets from error payloads and structured logs.
- Treat job descriptions and LLM outputs as untrusted plain text. Never render them with `dangerouslySetInnerHTML`.
- Validate outbound links to allow only `http:` and `https:` schemes with `rel="noopener noreferrer"`.
- Store uploaded PDFs outside the web root with mode `0600` and serve them only via authenticated download routes with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.

## Dependencies & Scope

- Ask before adding, removing, or upgrading npm dependencies or editing `pnpm-lock.yaml`.
- Keep changes strictly scoped to the current task. Do not add speculative abstractions, unused ports, or features outside the spec.

## Frontend Reuse Check

- Before building a new complex UI block, inspect existing components under `apps/web/src/features/` (and `apps/web/src/components/ui/` once created) and reuse or extend them when appropriate.
- Create `apps/web/src/components/ui/` and extract a shared primitive into it once a pattern repeats across 2 or more views.

## Git & Verification Discipline

- Make atomic commits: one logical change per commit.
- Use Conventional Commit subject lines under 50 characters (for example, `feat(api): add session cookie parser`).
- Every commit must pass formatting, lint, typecheck, unit/integration tests, and build (via root `check` in `package.json`). Also run `test:e2e` for UI, auth, routing, or end-to-end flow changes.
- Never skip failing checks or soften lint/test rules to make a change pass.
