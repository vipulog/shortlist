import {
  APPLICATION_VIEWS,
  applicationDtoSchema,
  authMeSchema,
  ingestRunListSchema,
  jobDetailSchema,
  jobListResponseSchema,
  preferencesSchema,
  resumeListSchema,
  viewsSummarySchema,
} from '@shortlist/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../app/api-client.js';
import { createDemoRequest } from './request.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('demo workspace', () => {
  it('serves contract-valid, linked examples in every view', () => {
    const request = createDemoRequest();
    const resumes = resumeListSchema.parse(request('/api/resumes'));
    const runs = ingestRunListSchema.parse(request('/api/ingest/runs'));
    expect(authMeSchema.parse(request('/api/auth/me')).llmConfigured).toBe(false);
    expect(
      preferencesSchema.parse(request('/api/preferences')).targetSearchPhrases.length,
    ).toBeGreaterThan(0);
    expect(runs.every((run) => run.finishedAt && run.status !== 'running')).toBe(true);
    const ids = new Set<string>();
    for (const view of APPLICATION_VIEWS) {
      const { items } = jobListResponseSchema.parse(request(`/api/jobs?view=${view}`));
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(ids.has(item.id)).toBe(false);
        ids.add(item.id);
        const job = jobDetailSchema.parse(request(`/api/jobs/${item.id}`));
        expect(job).toMatchObject(item);
        expect(job.applyUrl).toBeNull();
        expect(job.canonicalUrl).toBeNull();
        const recommendation = job.latestScore?.recommendedResumeId;
        const label = resumes.find(({ id }) => id === recommendation)?.label ?? null;
        expect(job.latestScore?.recommendedResumeLabel).toBe(label);
        expect(runs.some((run) => run.id === job.ingestRunId)).toBe(job.source === 'freehire');
      }
    }
  });

  it('combines source, text, score and experience filters including unknown years', () => {
    const request = createDemoRequest();
    const filters = '/api/jobs?source=manual&q=oRBiT&minScore=85&maxYearsExp=2';
    expect(request(filters)).toMatchObject({
      total: 1,
      items: [{ title: 'API Engineer', postedAt: null }],
    });
    expect(request(filters + '&includeUnknownYears=false')).toMatchObject({ total: 0 });
    expect(request('/api/jobs?q=%25')).toMatchObject({ total: 0 });
    expect(request('/api/jobs?q=northstar&minScore=95')).toMatchObject({ total: 0 });
    expect(request('/api/jobs?q=northstar&maxYearsExp=2')).toMatchObject({ total: 0 });
  });

  it('sorts before paginating and keeps detail-only fields out of lists', () => {
    const request = createDemoRequest();
    const first = jobListResponseSchema.parse(request('/api/jobs?limit=1'));
    expect(first.items[0]?.title).toBe('Backend Engineer');
    const second = request('/api/jobs?sort=score&offset=1&limit=1');
    expect(second).toMatchObject({ total: 18, items: [{ title: 'Design Systems Engineer' }] });
    expect(second).not.toHaveProperty('items.0.jdText');
  });

  it('computes overdue counts in the fictional owner timezone across a year boundary', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-12-31T18:31:00Z'));
    const request = createDemoRequest();
    const summary = () => viewsSummarySchema.parse(request('/api/views/summary'));
    expect(summary()).toMatchObject({
      overdueFollowUps: 2,
      activeInterviews: 3,
      unreviewedMatches: 18,
    });
    const { id } = jobListResponseSchema.parse(request('/api/jobs')).items[0]!;
    const patch = (followUpDate: string) =>
      request(`/api/applications/${id}`, {
        method: 'PATCH',
        body: { status: 'interview', followUpDate },
      });
    patch('2031-01-01');
    expect(summary()).toMatchObject({
      overdueFollowUps: 2,
      activeInterviews: 4,
      unreviewedMatches: 17,
    });
    patch('2030-12-31');
    expect(summary().overdueFollowUps).toBe(3);
  });

  it('preserves first application and closure times, clears archived reminders and records only changes', () => {
    vi.useFakeTimers();
    const request = createDemoRequest();
    const { id } = jobListResponseSchema.parse(request('/api/jobs')).items[0]!;
    const detail = () => jobDetailSchema.parse(request(`/api/jobs/${id}`));
    function patch(body: unknown) {
      vi.advanceTimersByTime(1000);
      return applicationDtoSchema.parse(
        request(`/api/applications/${id}`, { method: 'PATCH', body }),
      );
    }
    const resume = resumeListSchema.parse(request('/api/resumes'))[0]!;
    const saved = patch({ status: 'saved', followUpDate: '2031-02-03' });
    expect(saved.appliedAt).toBeNull();
    const edited = patch({ chosenResumeId: resume.id, notes: 'Prepare questions.' });
    expect(edited.chosenResumeLabel).toBe(resume.label);
    expect(detail().events).toHaveLength(3);
    const applied = patch({ status: 'applied' });
    expect(applied.appliedAt).toBe(applied.updatedAt);
    const closed = patch({ status: 'withdrawn', followUpDate: '2031-02-04' });
    expect(closed).toMatchObject({
      followUpDate: null,
      closedAt: closed.updatedAt,
      appliedAt: applied.appliedAt,
    });
    expect(detail().events[0]).toMatchObject({
      eventType: 'follow_up_cleared',
      metadata: { previousFollowUpDate: '2031-02-03' },
    });
    expect(patch({ status: 'dismissed' }).closedAt).toBe(closed.closedAt);
    expect(patch({ status: 'new', chosenResumeId: null })).toMatchObject({
      appliedAt: applied.appliedAt,
      closedAt: null,
      chosenResumeLabel: null,
      notes: 'Prepare questions.',
    });
  });

  it('leaves the original record intact on validation errors and unknown resume IDs', () => {
    const request = createDemoRequest();
    const { id } = jobListResponseSchema.parse(request('/api/jobs')).items[0]!;
    const before = jobDetailSchema.parse(request(`/api/jobs/${id}`));
    for (const body of [
      { followUpDate: '2030-02-30' },
      { notes: 'x'.repeat(20001) },
      { chosenResumeId: id, status: 'applied' },
    ]) {
      expect(() => request(`/api/applications/${id}`, { method: 'PATCH', body })).toThrow(
        ApiClientError,
      );
    }
    expect(request(`/api/jobs/${id}`)).toEqual(before);
  });

  it.each([
    ['GET', '/api/jobs?limit=-1', 400],
    ['GET', '/api/jobs/unknown', 400],
    ['PATCH', '/api/applications/unknown', 400],
    ['GET', '/api/jobs/11111111-1111-4111-8111-111111111111', 404],
    ['PATCH', '/api/applications/11111111-1111-4111-8111-111111111111', 404],
    ['GET', '/api/resumes/example/file', 403],
    ['POST', '/api/auth/logout', 403],
    ['POST', '/api/ingest/runs', 403],
    ['POST', '/api/jobs/manual', 403],
    ['PUT', '/api/preferences', 403],
    ['GET', 'https://example.com/api/jobs', 403],
  ] as const)('rejects %s %s locally', (method, path, status) => {
    const request = createDemoRequest();
    expect(() => request(path, { method, body: {} })).toThrow(expect.objectContaining({ status }));
  });
});
