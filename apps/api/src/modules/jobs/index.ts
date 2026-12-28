export { canonicalizeOptionalUrl, canonicalizeUrl } from './canonicalize.js';
export { findExcludedTitleWord, isTitleExcluded } from './exclusions.js';
export type { JobForScoring, RecordJobScoreInput, ScoringContext, UpsertJobInput } from './repo.js';
export {
  countJobsByScoringStatus,
  getJobById,
  getJobForScoring,
  ingestManualJob,
  listJobs,
  listJobsForScoring,
  markJobScoringFailed,
  recordJobScore,
  setJobsScoringError,
  upsertDiscoveredJob,
  type ManualJobInput,
  type ScoringContextProvider,
} from './service.js';
export { createJobsRouter, type JobsRouterDeps } from './router.js';
