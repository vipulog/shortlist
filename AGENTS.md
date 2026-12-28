# AGENTS.md

Concise engineering rules for coding agents working in Shortlist.

## Project Orientation

- **Product brief:** [PRODUCT.md](PRODUCT.md)
- **Design system:** `DESIGN.md` (created before UI implementation begins)
- **Architecture decisions:** [docs/adr/](docs/adr/)
- **Testing standards:** [docs/writing-good-tests.md](docs/writing-good-tests.md)
- **Commands:** Defined in [package.json](package.json) (do not duplicate them here)

## Architecture & Module Boundaries

- Monorepo layout:
  - `packages/contracts`: Zero-I/O, browser-safe Zod v4 DTOs, enums, and error envelopes. No Node, `pg`, or `express` imports.
  - `apps/api`: Express 5 + PostgreSQL 17. One-way layers: `app.ts` / `cli` -> `modules` -> `core`.
    - `core/` must never import `modules/`.
    - Read `process.env` only in `apps/api/src/core/config.ts` (enforced by ESLint).
    - Import other API modules only through their public `index.ts`. Keep the module DAG acyclic (`auth` standalone; `resumes`, `preferences`, `jobs`, `applications` never import `matching` or `ingestion`; `matching` never imports `ingestion`).
  - `apps/web`: React 19 + Vite + Tailwind CSS v4. Must not import server-only packages or `apps/api`.
- Build `@shortlist/contracts` before running lint, typecheck, or tests (root scripts already handle this).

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

- Before building a new complex UI block, inspect existing components under `apps/web/src/features/` and `apps/web/src/components/ui/` and reuse or extend them when appropriate.
- Extract a shared primitive into `apps/web/src/components/ui/` once a pattern repeats across 2 or more views.

## Git & Verification Discipline

- Make atomic commits: one logical change per commit.
- Use Conventional Commit subject lines under 50 characters (for example, `feat(api): add session cookie parser`).
- Every commit must be formatted, linted, typechecked, tested, and buildable before committing.
- Never skip failing checks or soften lint/test rules to make a change pass.
