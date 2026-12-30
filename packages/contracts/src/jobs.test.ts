import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STATUSES,
  APPLIED_STATUSES,
  VIEW_STATUSES,
  deriveRubricLabel,
  jobsQuerySchema,
  llmMatchParsedSchema,
  llmMatchWireSchema,
  manualJobRequestSchema,
  patchApplicationSchema,
  updatePreferencesSchema,
} from './index.js';

describe('contracts invariants', () => {
  it('partitions all application statuses across views without overlap', () => {
    const seen = Object.values(VIEW_STATUSES).flat();
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...APPLICATION_STATUSES].sort());
  });

  it('includes only valid application statuses in APPLIED_STATUSES', () => {
    for (const status of APPLIED_STATUSES) {
      expect(APPLICATION_STATUSES).toContain(status);
    }
    expect(APPLIED_STATUSES).not.toContain('new');
    expect(APPLIED_STATUSES).not.toContain('saved');
    expect(APPLIED_STATUSES).not.toContain('dismissed');
  });

  it('derives rubric labels at exact score boundaries', () => {
    expect(deriveRubricLabel(0)).toBe('Weak');
    expect(deriveRubricLabel(49)).toBe('Weak');
    expect(deriveRubricLabel(50)).toBe('Moderate');
    expect(deriveRubricLabel(74)).toBe('Moderate');
    expect(deriveRubricLabel(75)).toBe('Strong');
    expect(deriveRubricLabel(100)).toBe('Strong');
  });

  it('separates unconstrained wire schema from bounded post-parse LLM schema', () => {
    const outOfRange = {
      score: 120,
      recommendedResumeId: 'Resume 1',
      reasoning: 'Strong backend overlap.',
      minYearsExp: 45,
      riskNotes: [],
    };
    expect(llmMatchWireSchema.safeParse(outOfRange).success).toBe(true);
    expect(llmMatchParsedSchema.safeParse(outOfRange).success).toBe(false);

    const valid = {
      score: 82,
      recommendedResumeId: 'Resume 1',
      reasoning: 'Strong backend overlap.',
      minYearsExp: 3,
      riskNotes: ['Rotating on-call shifts'],
    };
    expect(llmMatchParsedSchema.safeParse(valid).success).toBe(true);
  });

  it('applies jobsQuerySchema defaults and enforces limit cap', () => {
    const defaults = jobsQuerySchema.parse({});
    expect(defaults.view).toBe('matches');
    expect(defaults.sort).toBe('date');
    expect(defaults.includeUnknownYears).toBe(true);
    expect(defaults.limit).toBe(50);
    expect(defaults.offset).toBe(0);

    const coerced = jobsQuerySchema.parse({
      view: 'pipeline',
      minScore: '60',
      maxYearsExp: '4',
      includeUnknownYears: 'true',
      limit: '100',
    });
    expect(coerced.minScore).toBe(60);
    expect(coerced.maxYearsExp).toBe(4);
    expect(coerced.includeUnknownYears).toBe(true);

    expect(jobsQuerySchema.parse({ includeUnknownYears: 'false' }).includeUnknownYears).toBe(false);
    expect(jobsQuerySchema.parse({ includeUnknownYears: false }).includeUnknownYears).toBe(false);

    expect(jobsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('validates manual job, patch application, and preferences bounds', () => {
    expect(
      manualJobRequestSchema.safeParse({
        title: 'Backend Engineer',
        company: 'Acme Corp',
        jdText: 'Build APIs in TypeScript and PostgreSQL.',
      }).success,
    ).toBe(true);

    expect(
      patchApplicationSchema.safeParse({
        followUpDate: '2027-01-05',
        chosenResumeId: null,
      }).success,
    ).toBe(true);
    expect(patchApplicationSchema.safeParse({ followUpDate: '2024-02-29' }).success).toBe(true);
    expect(patchApplicationSchema.safeParse({ followUpDate: '2000-02-29' }).success).toBe(true);
    expect(patchApplicationSchema.safeParse({ followUpDate: '05-01-2027' }).success).toBe(false);
    expect(patchApplicationSchema.safeParse({ followUpDate: '2026-02-31' }).success).toBe(false);
    expect(patchApplicationSchema.safeParse({ followUpDate: '2026-02-29' }).success).toBe(false);
    expect(patchApplicationSchema.safeParse({ followUpDate: '1900-02-29' }).success).toBe(false);
    expect(patchApplicationSchema.safeParse({ followUpDate: '2026-13-01' }).success).toBe(false);
    expect(patchApplicationSchema.safeParse({ followUpDate: '0000-01-01' }).success).toBe(false);

    expect(
      updatePreferencesSchema.safeParse({
        targetSearchPhrases: ['backend engineer'],
        country: 'in',
        excludedTitleWords: ['intern'],
        freehireSourceTypes: [],
        freehireOpenWithinDays: 14,
        freehireCountriesOnly: false,
      }).success,
    ).toBe(false);
  });
});
