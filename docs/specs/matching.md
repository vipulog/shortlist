# Matching Spec

## Scope

Single-call multi-resume job scoring using an OpenAI-compatible chat completions API with strict structured JSON output and Zod v4 post-validation.

## Requirements

- **Deterministic resume set:** Sort active resumes by `id` ascending and assign neutral prompt IDs (`Resume 1`..`Resume N`), mapping back to UUIDs server-side. Compute `resume_set_hash` as SHA-256 of sorted `(id, sha256)` pairs, excluding mutable labels.
- **Prompt layout & escaping:** Place static scoring instructions and sorted `<resume id="Resume N">` blocks first (prefix-cache friendly), and the untrusted `<job_description>` block last. Head-truncate job descriptions at `MAX_JD_CHARS_FOR_LLM` with a truncation flag. Escape closing XML tags in all interpolated content. Request plain-text `riskNotes[]` covering pay gaps/unpaid terms, bond/agreement clauses, night/rotating shifts, location/onsite mismatches, and vague scope.
- **Structured output call:** Use `openai` `zodResponseFormat` (`strict: true`, `llmMatchWireSchema`, no numeric `min`/`max` JSON Schema keywords). Omit the `tools` key completely. Set `max_completion_tokens: 4096` and a `30s` timeout.
- **Post-parse validation:** Validate parsed JSON with `llmMatchParsedSchema`. Map unknown `recommendedResumeId` values to `null` and log a warning. Derive `rubricLabel` in code via `deriveRubricLabel(score)`.
- **Retries & circuit breaker:** Retry transient `429` and `503` responses up to 2 times (`1s`, `3s`). Fast-trip the run circuit breaker without retrying on HTTP `401`, `402`, `403`, `404`, and quota errors (`auth_or_quota`), or open it after 5 consecutive `server_or_network` errors (`5xx`/network), keeping tripped and remaining batch jobs `'pending'` (or their current status on retry runs) with `scoring_error = 'paused_circuit_open'`. Keep HTTP `400` per-job (not `auth_or_quota`).
- **Concurrency:** Share a single `p-limit(LLM_CONCURRENCY)` queue across manual inline scoring, per-job re-scores, and batch ingestion scoring.
- **Zero resumes & unconfigured LLM:** During batch runs, skip scoring, keep jobs `'pending'`, and record a note in `ingest_runs.errors_json`. On `POST /api/jobs/:id/rescore`, return `409` with 0 resumes or active run, `503` when LLM config is missing, and `404` when the job does not exist.
- **Append-only re-score:** Always append a new `job_scores` row on success and set `jobs.scoring_status = 'scored'`. On failed manual re-score of an already-`'scored'` job, preserve `scoring_status = 'scored'` and return `502`/`503`.
- **Staleness helper:** Export `isScoreStale(latestScore, context)` comparing `resumeSetHash`, `modelId`, and `promptVersion`.
- **Module boundary:** `matching` must never import `ingestion`.

## API Contract

- `POST /api/jobs/:id/rescore`: Returns `200` with the appended `JobScoreDto`, `400` on invalid UUID, `404` missing job, `409` active run or zero resumes, `502`/`503` LLM failure or missing LLM config.
