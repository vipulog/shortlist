# ADR 0005: Single-Call Multi-Resume Matching

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Comparing each job against up to 5 resumes via separate LLM calls multiplies latency, cost, and inconsistent ranking, while batching many jobs into one call risks truncation and cross-job contamination.

## Decision

Score one job per structured LLM call against all active redacted resumes (each capped at `MAX_RESUME_CHARS=6000` after contact-info redaction). Key details:

- Use `openai` with Zod v4 `zodResponseFormat` (`strict: true`, no numeric `minimum`/`maximum` keywords, `tools` key omitted entirely). Validate bounds (`score` `0..100`, `minYearsExp` `null | 0..30`) post-parse in Zod v4 and derive `rubric_label` in code (`>= 75` Strong, `50..74` Moderate, `< 50` Weak).
- Place static instructions and sorted `<resume id="Resume N">` blocks before the untrusted `<job_description>` block (truncated at `MAX_JD_CHARS_FOR_LLM=20000`) to maximize prefix caching, escaping closing XML tags.
- Compute `resume_set_hash` from sorted `(id, sha256)` pairs (excluding mutable labels). Staleness compares the latest score's `(resume_set_hash, model_id, prompt_version)` to active state without automatic re-scoring.
- Bound concurrency with `p-limit(LLM_CONCURRENCY)` and protect runs with a circuit breaker that pauses remaining jobs (keeping their existing `scoring_status`, e.g., `'pending'` or `'failed'`) with `scoring_error = 'paused_circuit_open'`. Fast-trip on HTTP `401`, `402`, `403`, `404`, and quota errors (`auth_or_quota`) without retrying—pausing the tripping job too—so bad credentials, missing permissions, or misconfigured model/URL values halt immediately. Keep HTTP `400` per-job (not `auth_or_quota`) so a single poison-pill job description cannot halt a run.

## Consequences

- Settings previews the same contact-info-redacted text embedded in the LLM prompt (with closing XML tags escaped as `&lt;/`).
- Replacing or deleting a resume triggers zero automatic LLM spend; owners re-score per job on demand.
- Failed re-scoring on an already-scored job preserves its existing `'scored'` status.
