# Jobs Specification

## Scope

Discovery-safe job storage, URL canonicalization, whole-word title exclusion helpers, paginated job listing with staleness detection, job detail retrieval, manual JD intake, and the React workspace (`Matches`, `Saved`, `Pipeline`, `Archive`).

## Behavior & Invariants

- **URL canonicalization:** Allow only `http:` and `https:` schemes. Lowercase scheme and host, drop default ports, strip leading `www.` and fragments, preserve path case, drop trailing slash except `/`, strip tracking parameters (`utm_*`, `ref`, `src`, `fbclid`, `gclid`, `gh_src`, `lever-source`, `lever-via`, `trk`), preserve `gh_jid`, `jk`, and `jobId`, and sort remaining parameters deterministically. Empty or whitespace-only manual URLs normalize to `null`.
- **Whole-word exclusions:** Case-insensitive boundary matching (`(?<![\p{L}\p{N}])...(?![\p{L}\p{N}])`) so partial substrings (such as `intern` inside `Internal`) are not dropped. Manual JD intake bypasses title exclusions.
- **Transactional dual-index upsert:** Inside one transaction, look up by `(source, external_id)` when `external_id` is non-null, then by `canonical_url` when non-null. On match, refresh only `last_seen_at`, `apply_url`, and `posted_at` without overwriting `jd_text` or `applications`. On miss, insert `jobs`, `applications(status='new')`, and `application_events('created')`, guarding the insert with a `SAVEPOINT` so concurrent `23505` conflicts re-select and refresh cleanly.
- **Listing (`GET /api/jobs`):** Parameterized by `jobsQuerySchema` (`view`, `q`, `minScore`, `maxYearsExp`, `includeUnknownYears`, `source`, `sort`, `limit`, `offset`). Omits `jdText`. Selects latest score by `(created_at DESC, id DESC)`. Computes `isStale` against an injected `getScoringContext` callback returning `{ resumeSetHash, modelId, promptVersion } | null`. Escapes SQL `LIKE` wildcards in `q`.
- **Detail (`GET /api/jobs/:id`):** Returns full `JobDetailDto` including `jdText`, descending `scores`, and descending `events`. Missing IDs return `404`; invalid UUIDs return `400`.
- **Manual intake (`POST /api/jobs/manual`, `ingestManualJob`):** Route (registered before `/api/jobs/:id`) strips `canonicalUrl: null` or empty/whitespace-only strings before `manualJobRequestSchema` validation (normalizing them to `null`). `ingestManualJob` persists pasted JDs with `source='manual'`, `external_id=null`, and returns `{ job, created }`; the route runs inline `scoreJobIfIdle` when `created || job.scoringStatus === 'pending'` and responds `201` on insert or `200` on duplicate.
- **Scoring support helpers:** Export `getJobForScoring`, `listJobsForScoring` (newest-first), `countJobsByScoringStatus`, `recordJobScore` (append-only score + `'scored'` transition), `markJobScoringFailed` (preserves `'scored'`), and `setJobsScoringError` (updates error text without changing `scoring_status`).

## Frontend (`apps/web/src/features/jobs`)

- Parameterized `JobsWorkspace` accepting `view: ApplicationView` (`matches`, `saved`, `pipeline`, `archive`).
- Compact `SummaryStrip` on `Matches` linking overdue follow-ups and active interviews to `/pipeline`, unreviewed matches to `/matches`, and last run status to `/runs`.
- Filter toolbar (search, minimum score, max years + include unknown, source, sort date/score, clear link) and dense `48px–56px` rows with `tabular-nums`.
- Empty-state banner linking to `/settings` when no resumes or search phrases exist (on `Matches`).
- Slide-over `JobDetailDrawer` (`520px–600px` desktop, full-width mobile) rendering `jdText` and `reasoning` as plain text (`whitespace-pre-wrap`, `68ch` max width), `riskNotes` in a warning-tint callout, `http:`/`https:` outbound links with `rel="noopener noreferrer"`, mutable notes scratchpad (`min-h-[120px]`), `isStale` badge, and per-job `Re-score` button handling `409`, `502`, and `503`.
- `PasteJdModal` submitting to `POST /api/jobs/manual` and invalidating `['jobs']` and `['summary']`.
