import { z } from 'zod';

export const resumeSchema = z.object({
  id: z.string().uuid(),
  label: z.string().min(1).max(120),
  originalFilename: z.string().min(1),
  sha256: z.string().length(64),
  byteSize: z.number().int().positive(),
  extractedText: z.string(),
  scrubbedText: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ResumeDto = z.infer<typeof resumeSchema>;

export const resumeListSchema = z.array(resumeSchema);
