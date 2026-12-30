# Applications Specification

## Scope

User-owned application workflow transitions (`PATCH /api/applications/:jobId`), append-only event logging in `application_events`, and the `Matches` summary strip endpoint (`GET /api/views/summary`).

## Behavior & Invariants

- **Validation:** Reject invalid `PATCH /api/applications/:jobId` request bodies (with `fieldErrors`), invalid calendar `followUpDate` strings (validated by `isoDateSchema` via UTC round-trip check), malformed JSON, and invalid UUID/date PostgreSQL errors (`22P02`, `22007`, and `22008` mapped by the central error handler; `23514` remains a logged `500`) with `400 VALIDATION_ERROR`.
- **Unrestricted transitions (last-write-wins):** Any status in `APPLICATION_STATUSES` can transition to any other status without optimistic locking.
- **Transactional update:** Lock the `applications` row with `SELECT ... FOR UPDATE`; return `404 NOT_FOUND` if missing.
- **`applied_at`:** Set once via `COALESCE(applied_at, now())` when entering any status in `APPLIED_STATUSES` (which excludes `'new'`, `'saved'`, and `'dismissed'`). Entering `'dismissed'` never sets `applied_at`; returning to `'new'`, `'saved'`, or `'dismissed'` preserves any existing `applied_at`.
- **`closed_at` and Archive `follow_up_date`:**
  - Entering `Archive` sets `closed_at = now()` and clears `follow_up_date` to `NULL`, even when `followUpDate` is supplied in the same `PATCH`.
  - Moving within `Archive` (`Archive -> Archive`) preserves `closed_at` and keeps `follow_up_date = NULL`.
  - Leaving `Archive` clears `closed_at` to `NULL`.
- **`chosenResumeId`:** When non-null, verify the resume exists in `resumes` (returning `404 NOT_FOUND` if missing) and snapshot its current `label` into `chosen_resume_label`. Setting `null` clears both columns.
- **Notes scratchpad:** Mutable plain-text field (max 20,000 chars; the textarea omits `maxLength` so oversized pastes return an explicit `400`) updated in place without emitting an event.
- **Events:** Append `'status_changed'` when status changes, and `'follow_up_set'` or `'follow_up_cleared'` when `follow_up_date` changes. Do not emit events for notes-only or resume-only edits.
- **Summary (`GET /api/views/summary`):** Compute `overdueFollowUps` as `follow_up_date < today` in `OWNER_TZ`, `activeInterviews` (`status = 'interview'`), `unreviewedMatches` (`status = 'new'`), and `lastRun` from the latest `ingest_runs` row by `(started_at DESC, id DESC)`.
- **Date formatting:** Return `follow_up_date` via PostgreSQL `TO_CHAR(..., 'YYYY-MM-DD')` to prevent local timezone shifts.
