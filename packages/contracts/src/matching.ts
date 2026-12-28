import { z } from 'zod';

export const PROMPT_VERSION = 'v1';

export const RUBRIC_LABELS = ['Strong', 'Moderate', 'Weak'] as const;
export const rubricLabelSchema = z.enum(RUBRIC_LABELS);
export type RubricLabel = z.infer<typeof rubricLabelSchema>;

export function deriveRubricLabel(score: number): RubricLabel {
  if (score >= 75) {
    return 'Strong';
  }
  if (score >= 50) {
    return 'Moderate';
  }
  return 'Weak';
}

// Structured-output wire schema omits numeric min/max keywords for strict provider compatibility.
export const llmMatchWireSchema = z.object({
  score: z.number(),
  recommendedResumeId: z.string().nullable(),
  reasoning: z.string(),
  minYearsExp: z.number().nullable(),
  riskNotes: z.array(z.string()),
});
export type LlmMatchWire = z.infer<typeof llmMatchWireSchema>;

export const llmMatchParsedSchema = z.object({
  score: z.number().int().min(0).max(100),
  recommendedResumeId: z.string().nullable(),
  reasoning: z.string().trim().min(1),
  minYearsExp: z.number().int().min(0).max(30).nullable(),
  riskNotes: z.array(z.string().trim().min(1)).max(20),
});
export type LlmMatchParsed = z.infer<typeof llmMatchParsedSchema>;

export const jobScoreSchema = z.object({
  id: z.string().uuid(),
  jobId: z.string().uuid(),
  resumeSetHash: z.string(),
  modelId: z.string(),
  promptVersion: z.string(),
  score: z.number().int().min(0).max(100),
  rubricLabel: rubricLabelSchema,
  recommendedResumeId: z.string().uuid().nullable(),
  recommendedResumeLabel: z.string().nullable(),
  reasoning: z.string(),
  minYearsExp: z.number().int().min(0).max(30).nullable(),
  riskNotes: z.array(z.string()),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  latencyMs: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type JobScoreDto = z.infer<typeof jobScoreSchema>;
