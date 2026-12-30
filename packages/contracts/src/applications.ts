import { z } from 'zod';

export const APPLICATION_STATUSES = [
  'new',
  'saved',
  'dismissed',
  'applied',
  'screening',
  'interview',
  'offer',
  'accepted',
  'declined',
  'withdrawn',
  'rejected',
  'ghosted',
] as const;
export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

export const APPLICATION_VIEWS = ['matches', 'saved', 'pipeline', 'archive'] as const;
export const applicationViewSchema = z.enum(APPLICATION_VIEWS);
export type ApplicationView = z.infer<typeof applicationViewSchema>;

export const VIEW_STATUSES: Readonly<Record<ApplicationView, readonly ApplicationStatus[]>> = {
  matches: ['new'],
  saved: ['saved'],
  pipeline: ['applied', 'screening', 'interview', 'offer'],
  archive: ['accepted', 'declined', 'withdrawn', 'rejected', 'ghosted', 'dismissed'],
};

export const APPLIED_STATUSES: readonly ApplicationStatus[] = [
  'applied',
  'screening',
  'interview',
  'offer',
  'accepted',
  'declined',
  'withdrawn',
  'rejected',
  'ghosted',
];

export const EVENT_TYPES = [
  'created',
  'status_changed',
  'follow_up_set',
  'follow_up_cleared',
] as const;
export const eventTypeSchema = z.enum(EVENT_TYPES);
export type EventType = z.infer<typeof eventTypeSchema>;

export function isValidIsoCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const parsed = new Date(0);
  parsed.setUTCFullYear(year, month - 1, day);
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date')
  .refine(isValidIsoCalendarDate, 'Expected valid calendar date (YYYY-MM-DD)');

export const patchApplicationSchema = z.object({
  status: applicationStatusSchema.optional(),
  chosenResumeId: z.string().uuid().nullable().optional(),
  followUpDate: isoDateSchema.nullable().optional(),
  notes: z.string().max(20000).optional(),
});
export type PatchApplicationRequest = z.infer<typeof patchApplicationSchema>;

export const applicationDtoSchema = z.object({
  jobId: z.string().uuid(),
  status: applicationStatusSchema,
  chosenResumeId: z.string().uuid().nullable(),
  chosenResumeLabel: z.string().nullable(),
  followUpDate: isoDateSchema.nullable(),
  notes: z.string(),
  appliedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ApplicationDto = z.infer<typeof applicationDtoSchema>;

export const applicationEventDtoSchema = z.object({
  id: z.string().uuid(),
  jobId: z.string().uuid(),
  eventType: eventTypeSchema,
  fromStatus: applicationStatusSchema.nullable(),
  toStatus: applicationStatusSchema.nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type ApplicationEventDto = z.infer<typeof applicationEventDtoSchema>;

export const lastRunSummarySchema = z.object({
  id: z.string().uuid(),
  trigger: z.enum(['manual', 'retry_failed']),
  status: z.enum(['running', 'completed', 'partial', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});

export const viewsSummarySchema = z.object({
  overdueFollowUps: z.number().int().nonnegative(),
  activeInterviews: z.number().int().nonnegative(),
  unreviewedMatches: z.number().int().nonnegative(),
  lastRun: lastRunSummarySchema.nullable(),
});
export type ViewsSummaryDto = z.infer<typeof viewsSummarySchema>;
