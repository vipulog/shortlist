import {
  APPLIED_STATUSES,
  VIEW_STATUSES,
  type ApplicationEventDto,
  type JobDetailDto,
  type PatchApplicationRequest,
  type ResumeDto,
} from '@shortlist/contracts';
import { ApiClientError } from '../app/api-client.js';

// IDs only need to be unique inside one page. Keep the UUID shape even on HTTP previews.
let sequence = 0;
export function demoId(): string {
  return `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
}

// Used for both fictional history and interactive edits. Replace records so cached
// query results retain their previous values until the UI invalidates them.
export function updateApplication(
  job: JobDetailDto,
  patch: PatchApplicationRequest,
  resumes: ResumeDto[],
  now: string,
): JobDetailDto {
  const previous = job.application;
  const status = patch.status ?? previous.status;
  const archived = VIEW_STATUSES.archive.includes(status);
  const application = {
    ...previous,
    status,
    appliedAt: previous.appliedAt ?? (APPLIED_STATUSES.includes(status) ? now : null),
    closedAt: archived ? (previous.closedAt ?? now) : null,
    followUpDate: archived
      ? null
      : patch.followUpDate === undefined
        ? previous.followUpDate
        : patch.followUpDate,
    notes: patch.notes ?? previous.notes,
    updatedAt: now,
  };
  if (patch.chosenResumeId !== undefined) {
    const selected = resumes.find((resume) => resume.id === patch.chosenResumeId);
    if (patch.chosenResumeId !== null && !selected) {
      throw new ApiClientError(404, 'NOT_FOUND', 'Selected resume not found');
    }
    application.chosenResumeId = selected?.id ?? null;
    application.chosenResumeLabel = selected?.label ?? null;
  }

  const events = [...job.events];
  function record(eventType: ApplicationEventDto['eventType'], metadata: Record<string, unknown>) {
    events.unshift({
      id: demoId(),
      jobId: job.id,
      eventType,
      metadata,
      fromStatus: previous.status,
      toStatus: status,
      createdAt: now,
    });
  }
  if (status !== previous.status) record('status_changed', {});
  if (application.followUpDate !== previous.followUpDate) {
    if (application.followUpDate)
      record('follow_up_set', { followUpDate: application.followUpDate });
    else record('follow_up_cleared', { previousFollowUpDate: previous.followUpDate });
  }
  return { ...job, application, events };
}
