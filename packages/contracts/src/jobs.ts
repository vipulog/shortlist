import { z } from 'zod';
import {
  applicationDtoSchema,
  applicationEventDtoSchema,
  applicationViewSchema,
} from './applications.js';
import { jobScoreSchema } from './matching.js';

export const JOB_SOURCES = ['freehire', 'manual'] as const;
export const jobSourceSchema = z.enum(JOB_SOURCES);
export type JobSource = z.infer<typeof jobSourceSchema>;

export const SCORING_STATUSES = ['pending', 'scored', 'failed'] as const;
export const scoringStatusSchema = z.enum(SCORING_STATUSES);
export type ScoringStatus = z.infer<typeof scoringStatusSchema>;

export const JOB_SORTS = ['date', 'score'] as const;
export const jobSortSchema = z.enum(JOB_SORTS);
export type JobSort = z.infer<typeof jobSortSchema>;

export const manualJobRequestSchema = z.object({
  title: z.string().trim().min(1).max(240),
  company: z.string().trim().min(1).max(240),
  jdText: z.string().trim().min(1).max(200000),
  location: z.string().trim().max(240).optional(),
  canonicalUrl: z.string().trim().url().max(2048).optional(),
});
export type ManualJobRequest = z.infer<typeof manualJobRequestSchema>;

const booleanParamSchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true');

export const jobsQuerySchema = z.object({
  view: applicationViewSchema.default('matches'),
  q: z.string().trim().max(200).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  maxYearsExp: z.coerce.number().int().min(0).max(30).optional(),
  includeUnknownYears: booleanParamSchema.default(true),
  source: jobSourceSchema.optional(),
  sort: jobSortSchema.default('date'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type JobsQuery = z.infer<typeof jobsQuerySchema>;

export const jobListItemSchema = z.object({
  id: z.string().uuid(),
  source: jobSourceSchema,
  upstreamSource: z.string().nullable(),
  externalId: z.string().nullable(),
  canonicalUrl: z.string().nullable(),
  applyUrl: z.string().nullable(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  postedAt: z.string().nullable(),
  discoveredAt: z.string(),
  lastSeenAt: z.string(),
  scoringStatus: scoringStatusSchema,
  scoringError: z.string().nullable(),
  ingestRunId: z.string().uuid().nullable(),
  isStale: z.boolean(),
  latestScore: jobScoreSchema.nullable(),
  application: applicationDtoSchema,
});
export type JobListItemDto = z.infer<typeof jobListItemSchema>;

export const jobListResponseSchema = z.object({
  items: z.array(jobListItemSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type JobListResponseDto = z.infer<typeof jobListResponseSchema>;

export const jobDetailSchema = jobListItemSchema.extend({
  jdText: z.string(),
  scores: z.array(jobScoreSchema),
  events: z.array(applicationEventDtoSchema),
});
export type JobDetailDto = z.infer<typeof jobDetailSchema>;
