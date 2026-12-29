import { z } from 'zod';

export const INGEST_TRIGGERS = ['manual', 'retry_failed'] as const;
export const ingestTriggerSchema = z.enum(INGEST_TRIGGERS);
export type IngestTrigger = z.infer<typeof ingestTriggerSchema>;

export const INGEST_STATUSES = ['running', 'completed', 'partial', 'failed'] as const;
export const ingestStatusSchema = z.enum(INGEST_STATUSES);
export type IngestStatus = z.infer<typeof ingestStatusSchema>;

export const ingestCountsSchema = z.object({
  fetched: z.number().int().nonnegative(),
  droppedExcluded: z.number().int().nonnegative(),
  deduped: z.number().int().nonnegative(),
  inserted: z.number().int().nonnegative(),
  scored: z.number().int().nonnegative(),
  failedScoring: z.number().int().nonnegative(),
  deferredBacklog: z.number().int().nonnegative(),
});
export type IngestCounts = z.infer<typeof ingestCountsSchema>;

export const ingestRunSchema = z.object({
  id: z.string().uuid(),
  trigger: ingestTriggerSchema,
  status: ingestStatusSchema,
  phrases: z.array(z.string()),
  counts: ingestCountsSchema,
  fetchCapped: z.boolean(),
  providerRequests: z.array(z.record(z.string(), z.unknown())),
  llmCalls: z.number().int().nonnegative(),
  llmInputTokens: z.number().int().nonnegative(),
  llmOutputTokens: z.number().int().nonnegative(),
  errors: z.array(z.string()),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type IngestRunDto = z.infer<typeof ingestRunSchema>;

export const ingestRunCreatedSchema = z.object({
  runId: z.string().uuid(),
});
export type IngestRunCreatedDto = z.infer<typeof ingestRunCreatedSchema>;

export const ingestRunListSchema = z.array(ingestRunSchema);
