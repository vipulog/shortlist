# ADR 0002: Four Core Domain Tables

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

A job-discovery and application-tracking tool must ingest and re-see external postings without overwriting user edits, preserve historical LLM scores when resumes change, and keep an audit trail of pipeline transitions.

## Decision

Model the domain around four core tables alongside supporting tables (`users`, `sessions`, `preferences`, `resumes`, `ingest_runs`):

1. `jobs`: Source-owned postings with `jd_text` frozen after insert and dual deduplication via `(source, external_id)` partial unique index and nullable `canonical_url` unique constraint.
2. `job_scores`: Append-only LLM scoring records linked to `jobs`, with `recommended_resume_id` (`ON DELETE SET NULL`, also cleared in app code on in-place PDF replacement) plus immutable `recommended_resume_label` snapshots.
3. `applications`: Mutable 1:1 user workflow state per job (`status`, `chosen_resume_id` with `ON DELETE SET NULL` and also cleared in app code on in-place PDF replacement, `chosen_resume_label`, `follow_up_date`, `notes` scratchpad, `applied_at`, `closed_at`).
4. `application_events`: Append-only transition and follow-up event log enforced in repository code (no database trigger).

## Consequences

- Re-running discovery refreshes `last_seen_at`, `apply_url`, and `posted_at` (via `COALESCE`, preserving existing non-null `apply_url`/`posted_at` when incoming values are `null`) without touching `jd_text` or user workflow state.
- Replacing or deleting a resume never breaks historical score or application labels.
- Dismissed roles persist across future runs and can be restored from Archive.
- Trade-offs: `application_events` append-only semantics are enforced only in application code (no database trigger); frozen `jd_text` misses later upstream posting edits; and 1:1 `applications` per job prevents tracking separate re-applications to the same posting.
