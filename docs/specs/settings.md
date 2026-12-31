# Spec: Settings Page

The following describes the owner build. See [interactive demo](demo-mode.md) for the separate static build and its supported actions.

## Goal

Provide one calm `/settings` view composing resume management, search/discovery preferences, LLM configuration status, and owner sign-out.

## Requirements

- **Layout:** Follows `DESIGN.md` stacked form section cards (`1px` border, `8px` radius, `24px` vertical gap) within the workspace frame.
- **Sections:**
  1. **Resumes:** Upload PDFs constrained by the server-provided read-only `resumeLimits` from `/api/preferences` (`maxResumes` default 5 via `MAX_RESUMES`, `maxResumeBytes` default and max `5242880` bytes / 5 MB via `MAX_RESUME_BYTES`, `maxResumeChars` default 6,000 via `MAX_RESUME_CHARS`, `maxResumePages` default 10 via `MAX_RESUME_PAGES`), edit label or replace file, inspect a `Redacted`/`Extracted` text preview toggle (default `Redacted`; closing XML tags escaped as `&lt;/` when embedded in the LLM prompt), download PDF, and delete with confirmation modal. Gate uploads and limit copy cleanly while limits are loading, and show an inline error alert with retry if loading limits fails.
  2. **Search Preferences:** Edit target search phrases, country, excluded title words, and `freehire` defaults (`source_type`, `open_within_days`, `countries_only`).
     - Under `Target search phrases`, show title/relevance helper text, a dynamic 1-line budget readout from read-only `runLimits` (`N phrase(s) · up to min(N × maxPagesPerPhrase × 100, maxFetchedPerRun) fetched/run · maxJobsScoredPerRun scored/run`), and a single soft warning-toned hint when phrases share base words (after stripping role-suffix/stop words) or use broad single-word `"QA"` (base-word overlap takes precedence over broad single-word `"QA"`).
     - Warn on `Aggregators` with `~3× volume, reposts, and unrelated titles`.
     - Excluded title words default to an empty list. Enter up to 100 exclusions, one per line. Discovery matches whole words in job titles.
  3. **Account & Scoring Status:** Display authenticated owner email, read-only `llmConfigured` status badge (noting LLM keys are configured via server environment variables, never in the UI), and `Sign out` button calling `POST /api/auth/logout` and redirecting to `/login`. Queries `GET /api/auth/me` (`['auth', 'me']`) with the default `staleTime: 0` (unlike `useOwnerTz()`'s `5 min` `staleTime`) so `llmConfigured` refreshes when visiting `/settings`.
- **Safety:** Render all resume text and error messages as plain text (preserving line breaks); never use `dangerouslySetInnerHTML`.
