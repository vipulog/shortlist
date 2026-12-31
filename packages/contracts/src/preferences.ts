import { z } from 'zod';

export const FREEHIRE_SOURCE_TYPES = ['ats', 'company', 'aggregator'] as const;
export const freehireSourceTypeSchema = z.enum(FREEHIRE_SOURCE_TYPES);
export type FreehireSourceType = z.infer<typeof freehireSourceTypeSchema>;

export const updatePreferencesSchema = z.object({
  targetSearchPhrases: z.array(z.string().trim().min(1).max(160)).max(50),
  country: z.string().trim().min(2).max(10),
  excludedTitleWords: z.array(z.string().trim().min(1).max(80)).max(100),
  freehireSourceTypes: z.array(freehireSourceTypeSchema).min(1).max(3),
  freehireOpenWithinDays: z.number().int().min(1).max(365),
  freehireCountriesOnly: z.boolean(),
});
export type UpdatePreferencesRequest = z.infer<typeof updatePreferencesSchema>;

export const runLimitsSchema = z.object({
  maxFetchedPerRun: z.number().int().positive(),
  maxJobsScoredPerRun: z.number().int().positive(),
  maxPagesPerPhrase: z.number().int().positive(),
});
export type RunLimitsDto = z.infer<typeof runLimitsSchema>;

export const resumeLimitsSchema = z.object({
  maxResumes: z.number().int().positive(),
  maxResumeBytes: z.number().int().positive(),
  maxResumePages: z.number().int().positive(),
  maxResumeChars: z.number().int().positive(),
});
export type ResumeLimitsDto = z.infer<typeof resumeLimitsSchema>;

export const preferencesSchema = updatePreferencesSchema.extend({
  updatedAt: z.string(),
  runLimits: runLimitsSchema,
  resumeLimits: resumeLimitsSchema,
});
export type PreferencesDto = z.infer<typeof preferencesSchema>;
