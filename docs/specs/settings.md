# Spec: Settings Page

## Goal

Provide one calm `/settings` view composing resume management, search/discovery preferences, LLM configuration status, and owner sign-out.

## Requirements

- **Layout:** Follows `DESIGN.md` stacked `--color-surface` form section cards (`1px` border, `8px` radius, `24px` vertical gap) within the workspace frame.
- **Sections:**
  1. **Resumes (`ResumesSection`):** Upload up to 5 PDFs, edit label or replace file, inspect exact contact-info-redacted text preview, download PDF, and delete with confirmation modal.
  2. **Search Preferences (`PreferencesSection`):** Edit target search phrases, country, excluded title words, and `freehire` defaults (`source_type`, `open_within_days`, `countries_only`).
  3. **Account & Scoring Status:** Display authenticated owner email, read-only `llmConfigured` status badge (noting LLM keys are configured via server environment variables, never in the UI), and `Sign out` button calling `POST /api/auth/logout` and redirecting to `/login`.
- **Safety:** Render all resume text and error messages as plain text (`whitespace-pre-wrap`); never use `dangerouslySetInnerHTML`.
