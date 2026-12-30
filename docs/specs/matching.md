# Matching Spec

## Scope

Single-call multi-resume job scoring using an OpenAI-compatible chat completions API with strict structured JSON output and Zod v4 post-validation.

## Requirements

- **Deterministic resume set:** Sort active resumes by `id` ascending and assign neutral prompt IDs (`Resume 1`..`Resume N`), mapping back to UUIDs server-side. Compute `resume_set_hash` as SHA-256 of sorted `(id, sha256)` pairs, excluding mutable labels.
- **Prompt layout & escaping:** Place static scoring instructions and sorted `<resume id="Resume N">` blocks first (prefix-cache friendly), and the untrusted `<job_metadata>` and `<job_description>` blocks last. Head-truncate job descriptions at `MAX_JD_CHARS_FOR_LLM` with a truncation flag. Escape closing XML tags in all interpolated content. Request plain-text `riskNotes[]` covering pay gaps/unpaid terms, bond/agreement clauses, night/rotating shifts, location/onsite mismatches, and vague scope.
- **Structured output call:** Use `openai` `zodResponseFormat` (`strict: true`, `llmMatchWireSchema`, no numeric `min`/`max` JSON Schema keywords). Omit the `tools` key completely. Set `max_completion_tokens: 4096` and a `30s` timeout.
- **Post-parse validation:** Validate parsed JSON with `llmMatchParsedSchema`. Map unknown `recommendedResumeId` values to `null` and log a warning. Derive `rubricLabel` in code via `deriveRubricLabel(score)` (`>= 75` Strong, `50..74` Moderate, `< 50` Weak).
- **Retries & circuit breaker:** Retry transient `429` and `503` responses up to 2 times (`1s`, `3s`). Fast-trip the run circuit breaker without retrying on HTTP `401`, `402`, `403`, `404`, and quota errors (`auth_or_quota`), pausing the tripping job and remaining unstarted batch jobs with `scoring_error = 'paused_circuit_open'` while leaving their `scoring_status` unchanged (`'pending'` or `'failed'`). Any HTTP status outside `400`/`401`/`402`/`403`/`404` (including `408`, `422`, and non-quota `429` after retries) or network error is classified as `server_or_network`; 5 consecutive `server_or_network` errors open the breaker, recording that 5th job as `'failed'` (preserving `'scored'`) and pausing only subsequent unstarted batch jobs with `scoring_error = 'paused_circuit_open'` and unchanged `scoring_status`. With `LLM_CONCURRENCY > 1`, requests already in flight finish normally. Keep HTTP `400` per-job (not `auth_or_quota`). Classify malformed responses as `bad_output` on any of five triggers (no choices, non-empty `refusal`, blank/non-string `content`, invalid JSON, or Zod validation failure); `bad_output` is not retried and neither increments nor resets the circuit breaker.
- **Concurrency:** Share a single `p-limit(LLM_CONCURRENCY)` queue across manual inline scoring, per-job re-scores, and batch ingestion scoring.
- **Error cap & overflow:** Retain at most `50` secret-redacted error strings per batch scoring result and count any dropped errors in `suppressedErrors` so ingestion can append a single 51st sentinel entry (`... (N additional errors truncated)`).
- **Zero resumes & unconfigured LLM:** During batch runs with at least 1 candidate job, skip scoring, keep jobs in their existing status (`'pending'`, or `'failed'` on `retry_failed`), and record a note in `ingest_runs.errors_json`; when `jobs.length === 0`, return early with no error entry. On `POST /api/jobs/:id/rescore`, return `404` when the job does not exist, `409` on an active run, `503` when LLM config is missing, and `409` with 0 resumes (checked in that order).
- **Append-only re-score:** Always append a new `job_scores` row on success and set `jobs.scoring_status = 'scored'`. On failed manual re-score (and `scoreJobIfIdle`), set `scoring_status = 'failed'` and `scoring_error` unless the job is already `'scored'` (in which case preserve `scoring_status = 'scored'`), and return `502`/`503`.
- **Staleness helper:** Export `isScoreStale(latestScore, context)` comparing `resumeSetHash`, `modelId`, and `promptVersion`.
- **Module boundary:** `matching` must never import `ingestion`.

## API Contract

- `POST /api/jobs/:id/rescore`: Returns `200` with the appended `JobScoreDto`, `400` on invalid UUID, `404` missing job, `409` active run or zero resumes, or `502`/`503` with error code `'LLM_UNAVAILABLE'`: `502` for `bad_output`, `bad_request` (HTTP `400`), or upstream `502`; `503` for missing LLM config, `auth_or_quota`, other `server_or_network`, `aborted`, or unknown errors.
