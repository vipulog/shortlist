# ADR 0005: Single-Call Multi-Resume Matching

- **Status:** Accepted
- **Date:** `2026-12-28`

## Context

Comparing each job against up to 5 resumes via separate LLM calls multiplies latency, cost, and inconsistent ranking, while batching many jobs into one call risks truncation and cross-job contamination.

## Decision

Score one job per structured LLM call against all active redacted resumes (see [`docs/specs/matching.md`](../specs/matching.md) for live character caps, retry timings, score bounds, and rubric thresholds). Key details:

- Use `openai` with Zod v4 `zodResponseFormat` (`strict: true`, no numeric `minimum`/`maximum` keywords, `tools` key omitted entirely). Validate numeric bounds post-parse in Zod v4 and derive `rubric_label` in code.
- Place static instructions and sorted `<resume id="Resume N">` blocks before the untrusted `<job_description>` block (head-truncated at the configured JD limit) to maximize prefix caching, escaping closing XML tags.
- Compute `resume_set_hash` from sorted `(id, sha256)` pairs (excluding mutable labels). Staleness compares the latest score's `(resume_set_hash, model_id, prompt_version)` to active state without automatic re-scoring (returning `false` when either the latest score or active scoring context is `null`).
- Bound concurrency with `p-limit(LLM_CONCURRENCY)` and protect runs with a circuit breaker that pauses remaining jobs (keeping their existing `scoring_status`, e.g., `'pending'` or `'failed'`) with `scoring_error = 'paused_circuit_open'`. Fast-trips on HTTP `401`, `402`, `403`, `404`, and quota errors (`auth_or_quota`) without retrying—pausing the tripping job too—so bad credentials, missing permissions, or misconfigured model/URL values halt immediately, and trips after consecutive `server_or_network` errors (threshold and per-job status rules in [`docs/specs/matching.md`](../specs/matching.md)). Keep HTTP `400` per-job (not `auth_or_quota`) so a single poison-pill job description cannot halt a run.

## Consequences

- Settings previews the same contact-info-redacted text embedded in the LLM prompt (with closing XML tags escaped as `&lt;/`).
- Replacing or deleting a resume triggers zero automatic LLM spend; owners re-score per job on demand.
- Failed re-scoring on an already-scored job preserves its existing `'scored'` status.
- Trade-offs: prompt tokens scale with active resumes and scores have no cross-job calibration; head-truncation can drop bottom-of-JD warning signs; fast-tripping halts remaining batch scoring until manual retry; and post-parse numeric bound failures waste the LLM call cost.
