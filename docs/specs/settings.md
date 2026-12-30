# Spec: Settings Page

## Goal

Provide one calm `/settings` view composing resume management, search/discovery preferences, LLM configuration status, and owner sign-out.

## Requirements

- **Layout:** Follows `DESIGN.md` stacked `--color-surface` form section cards (`1px` border, `8px` radius, `24px` vertical gap) within the workspace frame.
- **Sections:**
  1. **Resumes (`ResumesSection`):** Upload PDFs constrained by the server-provided read-only `resumeLimits` from `/api/preferences` (`maxResumes` default 5 via `MAX_RESUMES`, `maxResumeBytes` default 5 MB via `MAX_RESUME_BYTES`, `maxResumeChars` default 6,000 via `MAX_RESUME_CHARS`; 10 pages max), edit label or replace file, inspect a `Redacted`/`Extracted` text preview toggle (default `Redacted`; closing XML tags escaped as `&lt;/` when embedded in the LLM prompt), download PDF, and delete with confirmation modal. Gate uploads and limit copy cleanly while limits are loading, and show an inline error alert with retry if loading limits fails.
  2. **Search Preferences (`PreferencesSection`):** Edit target search phrases, country, excluded title words, and `freehire` defaults (`source_type`, `open_within_days`, `countries_only`).
     - Under `Target search phrases`, show title/relevance helper text, a dynamic 1-line budget readout from read-only `runLimits` (`N phrase(s) · up to min(N × maxPagesPerPhrase × 100, maxFetchedPerRun) fetched/run · maxJobsScoredPerRun scored/run`), and a single soft `text-warning` hint when phrases share base words (after stripping role-suffix/stop words) or use broad single-word `"QA"` (base-word overlap takes precedence over broad single-word `"QA"`).
     - Warn on `Aggregators` with `~3× volume, reposts, and unrelated titles`.
     - Default excluded title words to empty, with an opt-in `+ Common non-dev` button that appends and case-insensitively deduplicates `recruiter`, `payroll`, `hr`, `sales`, `civil`, `garments`, and `intern`.
  3. **Account & Scoring Status:** Display authenticated owner email, read-only `llmConfigured` status badge (noting LLM keys are configured via server environment variables, never in the UI), and `Sign out` button calling `POST /api/auth/logout` and redirecting to `/login`.
- **Safety:** Render all resume text and error messages as plain text (`whitespace-pre-wrap`); never use `dangerouslySetInnerHTML`.
