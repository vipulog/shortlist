import type {
  JobDetailDto,
  JobListResponseDto,
  JobScoreDto,
  JobsQuery,
  ScoringStatus,
} from '@shortlist/contracts';
import type pg from 'pg';
import { canonicalizeOptionalUrl } from './canonicalize.js';
import {
  countJobsByScoringStatusRows,
  getJobDetailRow,
  getJobForScoringRow,
  listJobRows,
  listJobsForScoringRows,
  markJobScoringFailedRow,
  recordJobScoreRow,
  setJobsScoringErrorRows,
  upsertJobRow,
  type JobForScoring,
  type RecordJobScoreInput,
  type ScoringContext,
  type UpsertJobInput,
} from './repo.js';

export type ManualJobInput = {
  title: string;
  company: string;
  jdText: string;
  location?: string | undefined;
  canonicalUrl?: string | null | undefined;
};

export type ScoringContextProvider = () => Promise<ScoringContext | null>;

async function resolveContext(provider?: ScoringContextProvider): Promise<ScoringContext | null> {
  return provider ? provider() : null;
}

export async function upsertDiscoveredJob(
  pool: pg.Pool,
  input: UpsertJobInput,
): Promise<{ jobId: string; created: boolean }> {
  const canonicalUrl = canonicalizeOptionalUrl(input.canonicalUrl);
  return upsertJobRow(pool, {
    ...input,
    canonicalUrl,
  });
}

export async function ingestManualJob(
  pool: pg.Pool,
  input: ManualJobInput,
  getScoringContext?: ScoringContextProvider,
): Promise<{ job: JobDetailDto; created: boolean }> {
  const canonicalUrl = canonicalizeOptionalUrl(input.canonicalUrl);
  const { jobId, created } = await upsertJobRow(pool, {
    source: 'manual',
    externalId: null,
    canonicalUrl,
    title: input.title,
    company: input.company,
    location: input.location ?? '',
    jdText: input.jdText,
  });
  const context = await resolveContext(getScoringContext);
  const job = await getJobDetailRow(pool, jobId, context);
  if (!job) {
    throw new Error('Inserted manual job could not be loaded');
  }
  return { job, created };
}

export async function listJobs(
  pool: pg.Pool,
  query: JobsQuery,
  getScoringContext?: ScoringContextProvider,
): Promise<JobListResponseDto> {
  const context = await resolveContext(getScoringContext);
  return listJobRows(pool, query, context);
}

export async function getJobById(
  pool: pg.Pool,
  jobId: string,
  getScoringContext?: ScoringContextProvider,
): Promise<JobDetailDto | null> {
  const context = await resolveContext(getScoringContext);
  return getJobDetailRow(pool, jobId, context);
}

export async function getJobForScoring(
  pool: pg.Pool,
  jobId: string,
): Promise<JobForScoring | null> {
  return getJobForScoringRow(pool, jobId);
}

export async function listJobsForScoring(
  pool: pg.Pool,
  statuses: readonly ScoringStatus[],
  limit: number,
): Promise<JobForScoring[]> {
  return listJobsForScoringRows(pool, statuses, limit);
}

export async function countJobsByScoringStatus(
  pool: pg.Pool,
  statuses: readonly ScoringStatus[],
): Promise<number> {
  return countJobsByScoringStatusRows(pool, statuses);
}

export async function recordJobScore(
  pool: pg.Pool,
  input: RecordJobScoreInput,
): Promise<JobScoreDto> {
  return recordJobScoreRow(pool, input);
}

export async function markJobScoringFailed(
  pool: pg.Pool,
  jobId: string,
  errorMessage: string,
): Promise<void> {
  return markJobScoringFailedRow(pool, jobId, errorMessage);
}

export async function setJobsScoringError(
  pool: pg.Pool,
  jobIds: readonly string[],
  scoringError: string | null,
): Promise<void> {
  return setJobsScoringErrorRows(pool, jobIds, scoringError);
}
