import { z } from 'zod';

export const authStatusSchema = z.object({
  setupComplete: z.boolean(),
  authenticated: z.boolean(),
});
export type AuthStatus = z.infer<typeof authStatusSchema>;

export const setupRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(128),
});
export type SetupRequest = z.infer<typeof setupRequestSchema>;

export const loginRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authMeSchema = z.object({
  userId: z.number().int().positive(),
  email: z.string().email(),
  llmConfigured: z.boolean(),
  ownerTz: z.string().min(1),
});
export type AuthMe = z.infer<typeof authMeSchema>;
