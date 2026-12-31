# Shortlist

Single-user, self-hosted web application for discovering job postings, scoring them against uploaded PDF resumes (default limit 5, configurable via `MAX_RESUMES`), recommending the best resume per job, and tracking applications through one status pipeline.

**[Try the live demo](https://vipulog.github.io/shortlist/)** · [Run the demo locally](#interactive-demo) · [Self-host Shortlist](#setup)

## Setup

Use [the NixOS module or standalone Nix package](docs/nix.md) for a native installation, or follow the Docker Compose instructions below.

### Docker Compose

Self-host the owner workspace from a checkout with Docker Engine, Docker Compose v2, a POSIX shell and OpenSSL. The build includes Node and pnpm. Compose starts a private PostgreSQL 17 instance, runs migrations and serves the app and API on one loopback port.

```sh
cd deploy
sh init.sh
docker compose up --build --wait
```

**Create your owner account privately** at [http://127.0.0.1:3000/setup](http://127.0.0.1:3000/setup) before enabling any proxy. On a remote server, use `ssh -N -L 3000:127.0.0.1:3000 user@server` from your computer first. The first successful setup claims the workspace. Scoring is optional.

See the [deployment guide](deploy/README.md) for configuration, HTTPS, backups, restore and upgrades. For local development, follow [development setup](#development-setup).

## Interactive demo

With the [prerequisites](#prerequisites) for Node.js and pnpm installed, run:

```bash
pnpm install --frozen-lockfile
pnpm dev:demo
```

Open the local URL printed by Vite. No PostgreSQL, API, account, PDF files or model credentials are required. Open **Backend Engineer** at Northstar Labs to see why a strong match can still have warning signs. Try choosing a resume, marking a job applied, and setting a follow-up. The jobs, resumes, scores and runs are fictional. Each tab has its own workspace. Refresh or select **Reset demo** to discard edits.

Run **`pnpm build:demo`** to generate `apps/web/demo/dist/`, then **`pnpm preview:demo`** to preview it on port 4173. To host it, publish only the contents of that directory on a separate static hostname without an API proxy. Relative assets and hash routes such as `#/pipeline` work under a subdirectory without a rewrite rule. The standard build still requires owner authentication. See the [demo spec](docs/specs/demo-mode.md) for the supported actions.

### Publish the demo on GitHub Pages

1. In the repository, open **Settings → Pages → Build and deployment**. Set **Source** to **GitHub Actions**. The [CI workflow](.github/workflows/ci.yml) already handles publishing. No additional workflow, deployment branch or secrets are needed.
2. Push to `main`. After hygiene, verification, both browser suites, the Compose smoke test and the Nix checks pass, the deployment job publishes only the tested `apps/web/demo/dist/` directory. Pull requests run checks only.
3. Open the deployment URL in the completed **Actions → CI** run. Check that `#/pipeline` still opens after refreshing. For a fork, update the live demo link above to your Pages URL.

To redeploy, select **Actions → CI → Run workflow** on `main`. This repeats all checks. The deployment job skips revisions superseded on `main`. If you use environment protection rules, allow `main` to deploy to `github-pages`.

## Stack

- **Frontend (`apps/web`):** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Lucide icons
- **Backend (`apps/api`):** Node.js 22 (`>=22.12.0`), Express 5, TypeScript, PostgreSQL 17 (`node-pg-migrate`), `@node-rs/argon2`, `multer`, `unpdf`, `openai` + Zod v4
- **Shared contracts (`packages/contracts`):** Zero-I/O Zod v4 schemas, enums, and error envelopes
- **Testing:** Vitest, Supertest, Testing Library, Playwright

## Prerequisites

- Node.js `>=22.12.0` (see `.node-version`)
- `pnpm` matching `packageManager` in `package.json`
- PostgreSQL 17 for the owner workspace only

## Development setup

1. Install dependencies:

   ```bash
   pnpm install --frozen-lockfile
   ```

2. Copy environment defaults and fill in database URLs and optional LLM settings:

   ```bash
   cp .env.example .env
   ```

   Leaving `LLM_BASE_URL`, `LLM_API_KEY`, or `LLM_MODEL` blank enables degraded boot: the server starts normally (`llmConfigured: false`), `POST /api/jobs/:id/rescore` checks `404` missing job, `409` active run, `503` unconfigured LLM, and `409` zero resumes (in that order), `POST /api/jobs/manual` saves jobs with `scoringStatus: 'pending'`, and `POST /api/ingest/runs` / `/runs/retry-failed` return `202` while skipping scoring.

   The API scripts (`pnpm dev`, `pnpm db:migrate`, `pnpm db:migrate:down`, and `@shortlist/api` `start`) automatically load the repository-root `.env` via `--env-file-if-exists=../../.env` (using `tsx` for dev/migrate and `node` for `start`).

3. Create your PostgreSQL databases (`shortlist` and `shortlist_test`), then run migrations:

   ```bash
   pnpm db:migrate
   ```

4. Run the development servers (`api` on `127.0.0.1:3000`, `web` Vite dev server with `/api` proxy):

   ```bash
   pnpm dev
   ```

5. Open the app and visit `/setup` once to create the single owner account. Account creation is locked permanently after the first user is created.

## Verification Scripts

All workspace commands live in `package.json`:

- `pnpm build` — builds `@shortlist/contracts`, `@shortlist/api`, and `@shortlist/web`
- `pnpm format` / `pnpm format:check` — Prettier formatting
- `pnpm lint` — builds contracts and runs ESLint flat config
- `pnpm typecheck` — builds contracts and runs `tsc --noEmit` across all packages and `tests/e2e/tsconfig.json`
- `pnpm test:unit` — runs unit tests in contracts, api, and web
- `pnpm test:integration` — runs API integration tests against `TEST_DATABASE_URL` (requires PostgreSQL running locally and `TEST_DATABASE_URL` ending with `_test` exported in your shell because `.env` is not loaded automatically)
- `pnpm test:e2e:demo` — builds the static demo and runs offline Playwright tests on port 4174 with Chromium, without the API or database
- `pnpm test:e2e` — runs offline Playwright smoke tests (requires PostgreSQL running locally, `TEST_DATABASE_URL` ending with `_test` exported in your shell since `.env` is not loaded automatically, a prior `pnpm build`, Playwright Chromium via `pnpm exec playwright install chromium`, and free ports `3100` (`E2E_API_PORT`/`API_PORT`) and `4199`)
- `pnpm check` — runs build, format check, lint, typecheck, unit, and integration tests (requires PostgreSQL running locally and `TEST_DATABASE_URL` set as above)

## Continuous integration

The [CI workflow](.github/workflows/ci.yml) runs hygiene, verification, browser tests, a Compose smoke test and [Nix checks](docs/nix.md#updating-the-package) in parallel. The smoke test builds a fresh stack, creates the owner, uploads a PDF and verifies the session and download after both containers are recreated. Each new run for a pull request cancels superseded runs for that PR. Pushes and manual runs proceed independently.

Hygiene checks all tracked files against the 500 KB limit. Gitleaks scans commits since the PR base on pull requests and the full history reachable from HEAD on pushes and manual runs. Local pre-commit scans use the staged changes.

To reproduce CI hygiene locally with [prek](https://prek.j178.dev/), use a checkout with full history. For a PR, set `GITLEAKS_RANGE=origin/main..HEAD` after updating the base ref.

```bash
prek run --all-files --stage manual --skip prettier-check --skip eslint
```

The Verify job runs Prettier and ESLint separately.

When updating a GitHub Action, verify the release in the upstream repository and update both the full commit SHA and its version comment. For annotated tags, use the underlying commit SHA.

## Backups & Operations

- **Paired backups:** Back up both PostgreSQL (`pg_dump`) and `DATA_DIR/resumes` together before running migrations or upgrades. Restoring only one leaves database rows and stored PDFs out of sync.
- **Health probes:** `GET /api/healthz` checks process liveness; `GET /api/readyz` checks PostgreSQL connectivity (`SELECT 1`) and `DATA_DIR` write access.
- **Live smoke CLI:** Run `pnpm --filter @shortlist/api exec tsx --env-file-if-exists=../../.env src/cli/smoke-live.ts` for manual end-to-end checks against live external services (requires `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL`, and uses `FREEHIRE_BASE_URL`, `FREEHIRE_HEALTH_URL`, `FREEHIRE_USER_AGENT`, and `MAX_JD_CHARS_FOR_LLM` with their defaults; excluded from `pnpm check`).
- **Manual password reset:** A CLI reset script is deferred. To reset the single owner password directly in PostgreSQL, generate an Argon2id hash with `@node-rs/argon2` and update `users` for `id = 1`, then clear active sessions:

  ```bash
  # Ensure DATABASE_URL is exported in your shell (for example, from .env).
  read -r -s -p "New password (1–128 chars to match /login): " NEW_PASSWORD && echo
  NEW_HASH=$(printf '%s' "$NEW_PASSWORD" | pnpm --filter @shortlist/api exec node --input-type=module -e "import { readFileSync } from 'node:fs'; import { hash } from '@node-rs/argon2'; process.stdout.write(await hash(readFileSync(0, 'utf8')));")
  unset NEW_PASSWORD
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v hash="$NEW_HASH" <<'SQL'
  BEGIN;
  UPDATE users SET password_hash = :'hash' WHERE id = 1;
  DELETE FROM sessions;
  COMMIT;
  SQL
  unset NEW_HASH
  ```

  Confirm `psql` reports `UPDATE 1`, then sign in again via `/login`.
