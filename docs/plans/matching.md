# Matching Plan

1. Implement `apps/api/src/modules/matching/prompt.ts` with deterministic resume sorting, `computeResumeSetHash`, closing-tag escaping, JD head truncation, and `buildMatchPrompt`.
2. Implement `apps/api/src/modules/matching/client.ts` wrapping `openai` `zodResponseFormat(llmMatchWireSchema, 'job_match')` with omitted `tools`, `max_completion_tokens: 4096`, `30s` timeout, injectable sleep/retries (`429`/`503`), circuit breaker, and `llmMatchParsedSchema` post-validation.
3. Add `apps/api/tests/fixtures/llm-score.json` and unit tests in `apps/api/src/modules/matching/client.test.ts` covering prompt ordering, escaping, truncation, omitted `tools`, unknown `recommendedResumeId`, rubric derivation, retries, and circuit breaker transitions.
4. Implement `apps/api/src/modules/matching/service.ts`, `router.ts`, and `index.ts` accepting typed dependencies for upstream resume/job queries, shared `p-limit`, `isScoreStale`, manual inline scoring, batch scoring, and `POST /api/jobs/:id/rescore`.
5. Add `apps/api/tests/integration/matching.integration.test.ts` against PostgreSQL 17 and the local stub server covering zero-resume `409`, active-run `409`, missing-job `404`, unconfigured LLM `503`, append-only re-score, preserving `'scored'` on failure, and `isScoreStale`.
