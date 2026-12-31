import {
  jobDetailSchema,
  jobsQuerySchema,
  patchApplicationSchema,
  type ViewsSummaryDto,
} from '@shortlist/contracts';
import { ApiClientError, type ApiRequestOptions } from '../app/api-client.js';
import { getTodayIsoInTimeZone } from '../app/owner-tz.js';
import { updateApplication } from './applications.js';
import { listJobs } from './jobs.js';
import { createWorkspace } from './seed.js';

export function createDemoRequest() {
  const { profile, jobs, preferences, resumes, runs } = createWorkspace(new Date());

  function findJob(id: string) {
    if (!jobDetailSchema.shape.id.safeParse(id).success) {
      throw new ApiClientError(400, 'VALIDATION_ERROR', 'Invalid job ID');
    }
    const index = jobs.findIndex((job) => job.id === id);
    const job = jobs[index];
    if (!job) throw new ApiClientError(404, 'NOT_FOUND', 'Job not found');
    return { job, index };
  }

  function summary(): ViewsSummaryDto {
    const today = getTodayIsoInTimeZone(profile.ownerTz);
    const latest = runs[0];
    return {
      unreviewedMatches: jobs.filter(({ application }) => application.status === 'new').length,
      activeInterviews: jobs.filter(({ application }) => application.status === 'interview').length,
      overdueFollowUps: jobs.filter(
        ({ application }) => application.followUpDate && application.followUpDate < today,
      ).length,
      lastRun: latest
        ? {
            id: latest.id,
            trigger: latest.trigger,
            status: latest.status,
            startedAt: latest.startedAt,
            finishedAt: latest.finishedAt,
          }
        : null,
    };
  }

  return function request(path: string, { method = 'GET', body }: ApiRequestOptions = {}) {
    if (method === 'GET') {
      const [pathname, query] = path.split('?');
      switch (pathname) {
        case '/api/auth/me':
          return profile;
        case '/api/preferences':
          return preferences;
        case '/api/resumes':
          return resumes;
        case '/api/ingest/runs':
          return runs;
        case '/api/views/summary':
          return summary();
        case '/api/jobs': {
          const parsed = jobsQuerySchema.safeParse(Object.fromEntries(new URLSearchParams(query)));
          if (!parsed.success)
            throw new ApiClientError(400, 'VALIDATION_ERROR', 'Invalid job filters');
          return listJobs(jobs, parsed.data);
        }
      }
      const id = /^\/api\/jobs\/([^/]+)$/.exec(path)?.[1];
      if (id) return findJob(id).job;
    }
    const id = /^\/api\/applications\/([^/]+)$/.exec(path)?.[1];
    if (method === 'PATCH' && id) {
      const parsed = patchApplicationSchema.safeParse(body);
      if (!parsed.success)
        throw new ApiClientError(400, 'VALIDATION_ERROR', parsed.error.issues[0]!.message);
      const { job, index } = findJob(id);
      const updated = updateApplication(job, parsed.data, resumes, new Date().toISOString());
      jobs[index] = updated;
      return updated.application;
    }
    throw new ApiClientError(403, 'FORBIDDEN', 'This action is unavailable in the demo.');
  };
}

export const demoRequest = createDemoRequest();
