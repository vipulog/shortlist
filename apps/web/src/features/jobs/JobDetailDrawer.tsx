import { isDemo } from '../../app/mode.js';
import {
  APPLICATION_STATUSES,
  VIEW_STATUSES,
  type ApplicationDto,
  type ApplicationStatus,
  type JobDetailDto,
  type JobScoreDto,
  type PatchApplicationRequest,
  type ResumeDto,
} from '@shortlist/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ExternalLink, RefreshCw, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { ApiClientError, apiRequest } from '../../app/api-client.js';
import { useOwnerTz } from '../../app/owner-tz.js';
import { useDialogFocus } from '../../components/ui/useDialogFocus.js';
import {
  formatShortDate,
  formatStatusLabel,
  getScoreToneClasses,
  getStatusToneClasses,
  isSafeHttpUrl,
} from './format.js';

export type JobDetailDrawerProps = {
  jobId: string | null;
  resumes: readonly ResumeDto[];
  onClose: () => void;
};

const ARCHIVE_STATUSES = new Set<ApplicationStatus>(VIEW_STATUSES.archive);

function formatRescoreError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 409) {
      return `Cannot re-score right now: ${error.message}`;
    }
    if (error.status === 503) {
      return `LLM unavailable: ${error.message}`;
    }
    if (error.status === 502) {
      return `Scoring failed: ${error.message}`;
    }
    return error.message;
  }
  return 'Re-scoring failed. Please try again.';
}

export function JobDetailDrawer({ jobId, resumes, onClose }: JobDetailDrawerProps) {
  const ownerTz = useOwnerTz();
  const queryClient = useQueryClient();
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [notesDraft, setNotesDraft] = useState<{ jobId: string; value: string } | null>(null);
  const [rescoreError, setRescoreError] = useState<{ jobId: string; message: string } | null>(null);
  const [patchError, setPatchError] = useState<{ jobId: string; message: string } | null>(null);

  useDialogFocus({
    isOpen: Boolean(jobId),
    dialogRef: drawerRef,
    onClose,
    initialFocusRef: closeButtonRef,
  });

  const jobQuery = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => apiRequest<JobDetailDto>(`/api/jobs/${jobId}`),
    enabled: Boolean(jobId),
  });

  const patchMutation = useMutation({
    mutationFn: (payload: PatchApplicationRequest) =>
      apiRequest<ApplicationDto>(`/api/applications/${jobId}`, {
        method: 'PATCH',
        body: payload,
      }),
    onSuccess: (updatedApplication, variables) => {
      if (jobId) {
        setPatchError((prev) => (prev?.jobId === jobId ? null : prev));
        queryClient.setQueryData<JobDetailDto | undefined>(['job', jobId], (current) =>
          current ? { ...current, application: updatedApplication } : current,
        );
        if (variables.notes !== undefined) {
          setNotesDraft((prev) => (prev?.jobId === jobId ? null : prev));
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['summary'] });
      if (jobId) {
        void queryClient.invalidateQueries({ queryKey: ['job', jobId] });
      }
    },
    onError: (error) => {
      if (!jobId) {
        return;
      }
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Failed to update application. Please try again.';
      setPatchError({ jobId, message });
    },
  });

  const rescoreMutation = useMutation({
    mutationFn: () =>
      apiRequest<JobScoreDto>(`/api/jobs/${jobId}/rescore`, {
        method: 'POST',
      }),
    onSuccess: () => {
      if (jobId) {
        setRescoreError((prev) => (prev?.jobId === jobId ? null : prev));
        void queryClient.invalidateQueries({ queryKey: ['job', jobId] });
      }
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['summary'] });
    },
    onError: (error) => {
      if (!jobId) {
        return;
      }
      setRescoreError({ jobId, message: formatRescoreError(error) });
    },
  });

  if (!jobId) {
    return null;
  }

  const job = jobQuery.data;
  const latestScore = job?.latestScore ?? null;
  const isArchived = job ? ARCHIVE_STATUSES.has(job.application.status) : false;
  const currentNotes =
    notesDraft && notesDraft.jobId === jobId ? notesDraft.value : (job?.application.notes ?? '');
  const notesDirty = Boolean(
    job && notesDraft?.jobId === jobId && currentNotes !== job.application.notes,
  );
  const safeCanonicalUrl = isDemo ? null : isSafeHttpUrl(job?.canonicalUrl);
  const safeApplyUrl = isDemo ? null : isSafeHttpUrl(job?.applyUrl);
  const activeRescoreError = rescoreError?.jobId === jobId ? rescoreError.message : null;
  const activePatchError = patchError?.jobId === jobId ? patchError.message : null;
  const isCircuitPaused =
    job?.scoringError === 'paused_circuit_open' &&
    (job.scoringStatus === 'pending' || job.scoringStatus === 'failed');

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-40 flex justify-end bg-ink/25"
      onClick={onClose}
    >
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={job ? `${job.title} details` : 'Job details'}
        tabIndex={-1}
        className="relative z-10 flex h-full w-full flex-col border-l border-border bg-surface shadow-drawer sm:w-[560px]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="sticky top-0 z-10 border-b border-border bg-surface px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {job ? (
                <>
                  <h2 className="text-section-title font-semibold text-ink">{job.title}</h2>
                  <p className="mt-0.5 text-dense text-ink-secondary">
                    {job.company}
                    {job.location ? ` · ${job.location}` : ''}
                    {job.source === 'manual'
                      ? ' · Manual'
                      : job.upstreamSource
                        ? ` · ${job.upstreamSource}`
                        : ' · freehire'}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-sm px-1.5 py-0.5 text-label font-medium ${getStatusToneClasses(job.application.status)}`}
                    >
                      {formatStatusLabel(job.application.status)}
                    </span>
                    {safeCanonicalUrl ? (
                      <a
                        href={safeCanonicalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-label font-medium text-accent hover:text-accent-hover hover:underline"
                      >
                        Posting
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                    {safeApplyUrl && safeApplyUrl !== safeCanonicalUrl ? (
                      <a
                        href={safeApplyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-label font-medium text-accent hover:text-accent-hover hover:underline"
                      >
                        Apply link
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                </>
              ) : (
                <h2 className="text-section-title font-semibold text-ink">Job details</h2>
              )}
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="Close job details"
              onClick={onClose}
              className="shrink-0 rounded-md p-1.5 text-ink-secondary hover:bg-surface-subtle hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {jobQuery.isLoading ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-lg bg-surface-subtle" />
              <div className="h-36 animate-pulse rounded-lg bg-surface-subtle" />
              <div className="h-48 animate-pulse rounded-lg bg-surface-subtle" />
            </div>
          ) : jobQuery.isError || !job ? (
            <div
              role="alert"
              className="rounded-lg border border-danger bg-danger-tint p-4 text-dense text-danger"
            >
              <p>Unable to load job details.</p>
              <button
                type="button"
                onClick={() => void jobQuery.refetch()}
                className="mt-2 rounded-md border border-danger/40 bg-surface px-3 py-1 text-label font-medium text-danger hover:bg-danger-tint"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {activePatchError ? (
                <div
                  role="alert"
                  className="rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger"
                >
                  {activePatchError}
                </div>
              ) : null}

              <section className="rounded-lg border border-border bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-label font-medium tracking-wide text-ink-secondary uppercase">
                    Application
                  </h3>
                  <div className="flex items-center gap-1.5">
                    {job.application.status !== 'saved' ? (
                      <button
                        type="button"
                        disabled={patchMutation.isPending}
                        onClick={() => patchMutation.mutate({ status: 'saved' })}
                        className="rounded-md border border-border-strong bg-surface px-2.5 py-1 text-label font-medium text-ink hover:bg-surface-subtle disabled:opacity-50"
                      >
                        Save
                      </button>
                    ) : null}
                    {job.application.status !== 'applied' ? (
                      <button
                        type="button"
                        disabled={patchMutation.isPending}
                        onClick={() => patchMutation.mutate({ status: 'applied' })}
                        className="rounded-md bg-accent px-2.5 py-1 text-label font-medium text-surface hover:bg-accent-hover disabled:opacity-50"
                      >
                        {isDemo ? 'Mark applied' : 'Apply'}
                      </button>
                    ) : null}
                    {job.application.status !== 'dismissed' ? (
                      <button
                        type="button"
                        disabled={patchMutation.isPending}
                        onClick={() => patchMutation.mutate({ status: 'dismissed' })}
                        className="rounded-md border border-border-strong bg-surface px-2.5 py-1 text-label font-medium text-ink-secondary hover:bg-surface-subtle disabled:opacity-50"
                      >
                        Dismiss
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="drawer-status"
                      className="block text-label font-medium text-ink-secondary"
                    >
                      Status
                    </label>
                    <select
                      id="drawer-status"
                      value={job.application.status}
                      disabled={patchMutation.isPending}
                      onChange={(event) =>
                        patchMutation.mutate({
                          status: event.target.value as ApplicationStatus,
                        })
                      }
                      className="mt-1 h-8 w-full rounded-md border border-border-strong bg-surface px-2 text-dense text-ink"
                    >
                      {APPLICATION_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {formatStatusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="drawer-follow-up"
                      className="block text-label font-medium text-ink-secondary"
                    >
                      Follow-up date
                    </label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        id="drawer-follow-up"
                        type="date"
                        value={job.application.followUpDate ?? ''}
                        disabled={patchMutation.isPending || isArchived}
                        onChange={(event) =>
                          patchMutation.mutate({
                            followUpDate: event.target.value ? event.target.value : null,
                          })
                        }
                        className="h-8 w-full rounded-md border border-border-strong bg-surface px-2 font-mono text-dense text-ink tabular-nums disabled:bg-surface-muted disabled:text-ink-muted"
                      />
                      {job.application.followUpDate ? (
                        <button
                          type="button"
                          disabled={patchMutation.isPending}
                          onClick={() => patchMutation.mutate({ followUpDate: null })}
                          className="h-8 rounded-md border border-border-strong bg-surface px-2 text-label text-ink-secondary hover:bg-surface-subtle"
                        >
                          Clear
                        </button>
                      ) : null}
                    </div>
                    {isArchived ? (
                      <p className="mt-1 text-label text-ink-muted">
                        Archived roles clear follow-up dates.
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3">
                  <label
                    htmlFor="drawer-resume"
                    className="block text-label font-medium text-ink-secondary"
                  >
                    Chosen resume
                  </label>
                  <select
                    id="drawer-resume"
                    value={job.application.chosenResumeId ?? ''}
                    disabled={patchMutation.isPending}
                    onChange={(event) =>
                      patchMutation.mutate({
                        chosenResumeId: event.target.value ? event.target.value : null,
                      })
                    }
                    className="mt-1 h-8 w-full rounded-md border border-border-strong bg-surface px-2 text-dense text-ink"
                  >
                    <option value="">None selected</option>
                    {resumes.map((resume) => (
                      <option key={resume.id} value={resume.id}>
                        {resume.label}
                      </option>
                    ))}
                  </select>
                  {job.application.chosenResumeId === null && job.application.chosenResumeLabel ? (
                    <p className="mt-1 text-label text-ink-muted">
                      Previously used: {job.application.chosenResumeLabel}
                    </p>
                  ) : null}
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="drawer-notes"
                      className="block text-label font-medium text-ink-secondary"
                    >
                      Notes
                    </label>
                    <button
                      type="button"
                      disabled={!notesDirty || patchMutation.isPending}
                      onClick={() => patchMutation.mutate({ notes: currentNotes })}
                      className="rounded-md border border-border-strong bg-surface px-2.5 py-1 text-label font-medium text-ink hover:bg-surface-subtle disabled:opacity-40"
                    >
                      {patchMutation.isPending && notesDirty ? 'Saving...' : 'Save notes'}
                    </button>
                  </div>
                  <textarea
                    id="drawer-notes"
                    value={currentNotes}
                    onChange={(event) => setNotesDraft({ jobId, value: event.target.value })}
                    placeholder={
                      isDemo
                        ? 'Try a sample note. Avoid personal details.'
                        : 'Scratchpad for contacts, prep notes, or compensation details...'
                    }
                    className="mt-1 min-h-[120px] w-full rounded-md border border-border-strong bg-surface p-3 text-body text-ink"
                  />
                </div>
              </section>

              <section className="rounded-lg border border-border bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-label font-medium tracking-wide text-ink-secondary uppercase">
                      Match evaluation {isDemo ? '· Example' : null}
                    </h3>
                    {job.isStale ? (
                      <span className="rounded-sm bg-warning-tint px-1.5 py-0.5 text-label font-medium text-warning">
                        Stale
                      </span>
                    ) : null}
                  </div>
                  {!isDemo ? (
                    <button
                      type="button"
                      disabled={rescoreMutation.isPending}
                      onClick={() => rescoreMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2.5 py-1 text-label font-medium text-ink hover:bg-surface-subtle disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${rescoreMutation.isPending ? 'animate-spin' : ''}`}
                      />
                      {rescoreMutation.isPending ? 'Re-scoring...' : 'Re-score'}
                    </button>
                  ) : null}
                </div>

                {activeRescoreError ? (
                  <div
                    role="alert"
                    className="mt-3 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger"
                  >
                    {activeRescoreError}
                  </div>
                ) : null}

                {job.scoringStatus === 'failed' && job.scoringError && !isCircuitPaused ? (
                  <div className="mt-3 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger">
                    <p className="font-medium">Scoring failed</p>
                    <p className="mt-0.5 whitespace-pre-wrap">{job.scoringError}</p>
                  </div>
                ) : null}

                {isCircuitPaused ? (
                  <div className="mt-3 rounded-md border border-warning/40 bg-warning-tint px-3 py-2 text-dense text-warning">
                    Scoring paused by circuit breaker. Re-run scoring from Runs or retry this job.
                  </div>
                ) : null}

                {latestScore ? (
                  <div className="mt-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-dense">
                      <span
                        className={`rounded-sm px-2 py-0.5 font-mono text-label font-semibold tabular-nums ${getScoreToneClasses(latestScore.score)}`}
                      >
                        {latestScore.score}
                      </span>
                      <span className="font-medium text-ink">{latestScore.rubricLabel}</span>
                      <span className="text-ink-muted">·</span>
                      <span className="text-ink-secondary tabular-nums">
                        {latestScore.minYearsExp === null
                          ? 'Years: Unknown'
                          : `${latestScore.minYearsExp}+ yrs`}
                      </span>
                      {latestScore.recommendedResumeLabel ? (
                        <>
                          <span className="text-ink-muted">·</span>
                          <span className="text-ink-secondary">
                            Resume: {latestScore.recommendedResumeLabel}
                          </span>
                        </>
                      ) : null}
                    </div>

                    {latestScore.riskNotes.length > 0 ? (
                      <div className="rounded-md border border-warning/30 bg-warning-tint p-3 text-warning">
                        <div className="flex items-center gap-1.5 text-label font-semibold">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Warning signs</span>
                        </div>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-dense whitespace-pre-wrap">
                          {latestScore.riskNotes.map((note, index) => (
                            <li key={`${latestScore.id}-risk-${index}`}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div>
                      <p className="text-label font-medium text-ink-secondary">Reasoning</p>
                      <p className="mt-1 max-w-[68ch] text-body whitespace-pre-wrap text-ink">
                        {latestScore.reasoning}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-dense text-ink-secondary">
                    No evaluation yet ({job.scoringStatus}).
                  </p>
                )}
              </section>

              <section className="rounded-lg border border-border bg-surface p-4">
                <h3 className="text-label font-medium tracking-wide text-ink-secondary uppercase">
                  Job description
                </h3>
                <div className="mt-2 max-w-[68ch] text-body whitespace-pre-wrap text-ink">
                  {job.jdText}
                </div>
              </section>

              {job.events.length > 0 ? (
                <section className="rounded-lg border border-border bg-surface p-4">
                  <h3 className="text-label font-medium tracking-wide text-ink-secondary uppercase">
                    Activity
                  </h3>
                  <ul className="mt-2 divide-y divide-border text-dense">
                    {job.events.map((event) => (
                      <li
                        key={event.id}
                        className="flex items-center justify-between gap-3 py-1.5 text-ink-secondary"
                      >
                        <span className="text-ink">
                          {event.eventType === 'created'
                            ? 'Posting added'
                            : event.eventType === 'status_changed'
                              ? `Status: ${event.fromStatus ? formatStatusLabel(event.fromStatus) : '—'} → ${event.toStatus ? formatStatusLabel(event.toStatus) : '—'}`
                              : event.eventType === 'follow_up_set'
                                ? 'Follow-up date set'
                                : 'Follow-up date cleared'}
                        </span>
                        <span className="shrink-0 font-mono text-label text-ink-muted tabular-nums">
                          {formatShortDate(event.createdAt, ownerTz)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
