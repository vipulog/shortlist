import { createHash } from 'node:crypto';
import type { JobScoreDto } from '@shortlist/contracts';

export type ScoringContext = {
  resumeSetHash: string;
  modelId: string;
  promptVersion: string;
};

export type ResumeHashInput = {
  id: string;
  sha256: string;
};

export function compareCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function computeResumeSetHash(resumes: ReadonlyArray<ResumeHashInput>): string {
  const sorted = [...resumes].sort(
    (a, b) => compareCodeUnit(a.id, b.id) || compareCodeUnit(a.sha256, b.sha256),
  );
  const payload = JSON.stringify(sorted.map((entry) => [entry.id, entry.sha256]));
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function isScoreStale(
  latestScore: Pick<JobScoreDto, 'resumeSetHash' | 'modelId' | 'promptVersion'> | null,
  activeContext: ScoringContext | null,
): boolean {
  if (!latestScore || !activeContext) {
    return false;
  }
  return (
    latestScore.resumeSetHash !== activeContext.resumeSetHash ||
    latestScore.modelId !== activeContext.modelId ||
    latestScore.promptVersion !== activeContext.promptVersion
  );
}
