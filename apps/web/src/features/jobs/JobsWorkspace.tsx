import { isDemo } from '../../app/mode.js';
import type {
  ApplicationDto,
  ApplicationStatus,
  ApplicationView,
  JobDetailDto,
  JobListResponseDto,
  JobSort,
  JobSource,
  PreferencesDto,
  ResumeDto,
  ViewsSummaryDto,
} from '@shortlist/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiClientError, apiRequest } from '../../app/api-client.js';
import { getTodayIsoInTimeZone, useOwnerTz } from '../../app/owner-tz.js';
import {
  VIEW_META,
  formatShortDate,
  formatStatusLabel,
  getScoreToneClasses,
  getStatusToneClasses,
  isFollowUpOverdue,
} from './format.js';
import { JobDetailDrawer } from './JobDetailDrawer.js';
import { PasteJdModal } from './PasteJdModal.js';
import { SummaryStrip } from './SummaryStrip.js';

export type JobsWorkspaceProps = {
  view: ApplicationView;
};

type FilterState = {
  q: string;
  minScore: string;
  maxYearsExp: string;
  includeUnknownYears: boolean;
  source: '' | JobSource;
  sort: JobSort;
  offset: number;
};

const DEFAULT_FILTERS: FilterState = {
  q: '',
  minScore: '',
  maxYearsExp: '',
  includeUnknownYears: true,
  source: '',
  sort: 'date',
  offset: 0,
};

const PAGE_SIZE = 50;

function buildJobsUrl(view: ApplicationView, filters: FilterState): string {
  const params = new URLSearchParams();
  params.set('view', view);
  params.set('sort', filters.sort);
  params.set('limit', String(PAGE_SIZE));
  params.set('offset', String(filters.offset));

  const trimmedQ = filters.q.trim();
  if (trimmedQ) {
    params.set('q', trimmedQ);
  }
  if (filters.minScore !== '') {
    params.set('minScore', filters.minScore);
  }
  if (filters.maxYearsExp !== '') {
    params.set('maxYearsExp', filters.maxYearsExp);
    params.set('includeUnknownYears', filters.includeUnknownYears ? 'true' : 'false');
  }
  if (filters.source !== '') {
    params.set('source', filters.source);
  }

  return `/api/jobs?${params.toString()}`;
}

function hasActiveFilters(filters: FilterState): boolean {
  return (
    filters.q.trim() !== '' ||
    filters.minScore !== '' ||
    filters.maxYearsExp !== '' ||
    filters.source !== '' ||
    filters.sort !== 'date'
  );
}

export function JobsWorkspace({ view }: JobsWorkspaceProps) {
  const ownerTz = useOwnerTz();
  const todayIso = getTodayIsoInTimeZone(ownerTz);
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const meta = VIEW_META[view];
  const isMatches = view === 'matches';
  const isPipeline = view === 'pipeline';

  const jobsQuery = useQuery({
    queryKey: ['jobs', view, filters],
    queryFn: () => apiRequest<JobListResponseDto>(buildJobsUrl(view, filters)),
  });

  const summaryQuery = useQuery({
    queryKey: ['summary'],
    queryFn: () => apiRequest<ViewsSummaryDto>('/api/views/summary'),
    enabled: isMatches,
  });

  const resumesQuery = useQuery({
    queryKey: ['resumes'],
    queryFn: () => apiRequest<ResumeDto[]>('/api/resumes'),
  });

  const preferencesQuery = useQuery({
    queryKey: ['preferences'],
    queryFn: () => apiRequest<PreferencesDto>('/api/preferences'),
    enabled: isMatches,
  });

  const quickPatchMutation = useMutation({
    mutationFn: ({ jobId, status }: { jobId: string; status: ApplicationStatus }) =>
      apiRequest<ApplicationDto>(`/api/applications/${jobId}`, {
        method: 'PATCH',
        body: { status },
      }),
    onSuccess: (_updated, variables) => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['summary'] });
      void queryClient.invalidateQueries({ queryKey: ['job', variables.jobId] });
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiClientError ? error.message : 'Unable to update application status.',
      );
    },
  });

  const resumes = resumesQuery.data ?? [];
  const missingResumes = resumesQuery.isSuccess && resumes.length === 0;
  const missingPhrases =
    preferencesQuery.isSuccess && preferencesQuery.data.targetSearchPhrases.length === 0;
  const showSetupBanner = isMatches && (missingResumes || missingPhrases);

  const activeFilters = hasActiveFilters(filters);
  const items = jobsQuery.data?.items ?? [];
  const total = jobsQuery.data?.total ?? 0;

  function updateFilters(patch: Partial<FilterState>) {
    setFilters((prev) => ({
      ...prev,
      ...patch,
      offset: patch.offset ?? 0,
    }));
  }

  function handlePasteSubmitted(job: JobDetailDto) {
    setIsPasteOpen(false);
    setSelectedJobId(job.id);
    void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    void queryClient.invalidateQueries({ queryKey: ['summary'] });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-page-title font-semibold text-ink">{meta.title}</h1>
          <p className="mt-0.5 text-dense text-ink-secondary">
            {isDemo && isMatches
              ? 'Open a role to see why a resume fits and what to watch for.'
              : meta.subtitle}
          </p>
        </div>
        {!isDemo ? (
          <button
            type="button"
            onClick={() => setIsPasteOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-dense font-medium text-surface transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" />
            Paste JD
          </button>
        ) : null}
      </div>

      {showSetupBanner ? (
        <section
          aria-label="Setup required"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3"
        >
          <div className="text-dense text-ink-secondary">
            <span className="font-medium text-ink">Finish workspace setup: </span>
            {missingResumes && missingPhrases
              ? 'upload at least one PDF resume and add target search phrases before running discovery and matching.'
              : missingResumes
                ? 'upload at least one PDF resume to enable matching.'
                : 'add target search phrases to enable automated discovery.'}
          </div>
          <Link
            to="/settings"
            className="shrink-0 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-label font-medium text-ink hover:bg-surface-subtle"
          >
            Open Settings
          </Link>
        </section>
      ) : null}

      {isMatches ? (
        <SummaryStrip
          summary={summaryQuery.data}
          isLoading={summaryQuery.isLoading}
          isError={summaryQuery.isError}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Search jobs"
          value={filters.q}
          onChange={(event) => updateFilters({ q: event.target.value })}
          placeholder="Search title, company, or location..."
          className="h-8 w-full rounded-md border border-border-strong bg-surface px-3 text-dense text-ink placeholder:text-ink-muted sm:w-64"
        />

        <select
          aria-label="Minimum score"
          value={filters.minScore}
          onChange={(event) => updateFilters({ minScore: event.target.value })}
          className="h-8 rounded-md border border-border-strong bg-surface px-2.5 text-dense text-ink"
        >
          <option value="">Any score</option>
          <option value="50">Score 50+</option>
          <option value="65">Score 65+</option>
          <option value="75">Score 75+</option>
          <option value="85">Score 85+</option>
        </select>

        <select
          aria-label="Maximum years experience"
          value={filters.maxYearsExp}
          onChange={(event) => updateFilters({ maxYearsExp: event.target.value })}
          className="h-8 rounded-md border border-border-strong bg-surface px-2.5 text-dense text-ink"
        >
          <option value="">Any years</option>
          <option value="1">Up to 1 yr</option>
          <option value="2">Up to 2 yrs</option>
          <option value="3">Up to 3 yrs</option>
          <option value="5">Up to 5 yrs</option>
          <option value="8">Up to 8 yrs</option>
          <option value="10">Up to 10 yrs</option>
        </select>

        {filters.maxYearsExp !== '' ? (
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 text-dense text-ink-secondary">
            <input
              type="checkbox"
              checked={filters.includeUnknownYears}
              onChange={(event) => updateFilters({ includeUnknownYears: event.target.checked })}
              className="rounded-sm border-border-strong accent-accent"
            />
            Include unknown years
          </label>
        ) : null}

        <select
          aria-label="Source filter"
          value={filters.source}
          onChange={(event) => updateFilters({ source: event.target.value as '' | JobSource })}
          className="h-8 rounded-md border border-border-strong bg-surface px-2.5 text-dense text-ink"
        >
          <option value="">All sources</option>
          <option value="freehire">freehire</option>
          <option value="manual">Manual</option>
        </select>

        <select
          aria-label="Sort jobs"
          value={filters.sort}
          onChange={(event) => updateFilters({ sort: event.target.value as JobSort })}
          className="h-8 rounded-md border border-border-strong bg-surface px-2.5 text-dense text-ink"
        >
          <option value="date">Newest first</option>
          <option value="score">Highest score</option>
        </select>

        {activeFilters ? (
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_FILTERS)}
            className="ml-auto text-label font-medium text-accent hover:text-accent-hover hover:underline"
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger"
        >
          {actionError}
        </div>
      ) : null}

      <section className="overflow-hidden rounded-lg border border-border bg-surface">
        {jobsQuery.isLoading ? (
          <div aria-label="Loading jobs" className="divide-y divide-border">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="flex h-[52px] items-center justify-between px-4">
                <div className="space-y-1.5">
                  <div className="h-3.5 w-52 animate-pulse rounded-sm bg-surface-subtle" />
                  <div className="h-3 w-36 animate-pulse rounded-sm bg-surface-subtle" />
                </div>
                <div className="h-5 w-20 animate-pulse rounded-sm bg-surface-subtle" />
              </div>
            ))}
          </div>
        ) : jobsQuery.isError ? (
          <div
            role="alert"
            className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger bg-danger-tint px-4 py-3 text-dense text-danger"
          >
            <span>Unable to load postings right now.</span>
            <button
              type="button"
              onClick={() => void jobsQuery.refetch()}
              className="rounded-md border border-danger/40 bg-surface px-3 py-1 text-label font-medium text-danger hover:bg-danger-tint"
            >
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="mx-auto max-w-[420px] px-4 py-10 text-center">
            <h2 className="text-section-title font-medium text-ink">
              {activeFilters ? 'No matching postings' : meta.emptyTitle}
            </h2>
            <p className="mt-1.5 text-dense text-ink-secondary">
              {activeFilters
                ? 'Try widening your search or clearing active filters.'
                : isDemo && isMatches
                  ? 'Reset the demo to review the sample matches again.'
                  : meta.emptyDescription}
            </p>
            <div className="mt-4">
              {activeFilters ? (
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_FILTERS)}
                  className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-dense font-medium text-ink hover:bg-surface-subtle"
                >
                  Clear filters
                </button>
              ) : isMatches && !isDemo ? (
                <button
                  type="button"
                  onClick={() => setIsPasteOpen(true)}
                  className="rounded-md bg-accent px-3 py-1.5 text-dense font-medium text-surface hover:bg-accent-hover"
                >
                  Paste JD
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-border" aria-label={`${meta.title} list`}>
            {items.map((item) => {
              const isSelected = selectedJobId === item.id;
              const overdue = isFollowUpOverdue(item.application.followUpDate, todayIso);

              return (
                <li
                  key={item.id}
                  className={`group flex min-h-[52px] items-center justify-between gap-4 px-4 py-2.5 transition-colors ${
                    isSelected
                      ? 'border-l-2 border-l-accent bg-accent-tint'
                      : 'hover:bg-surface-subtle'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setSelectedJobId(item.id)}
                      className="block max-w-full truncate text-left text-dense font-medium text-ink hover:text-accent"
                    >
                      {item.title}
                    </button>
                    <p className="truncate text-label text-ink-secondary">
                      {item.company}
                      {item.location ? ` · ${item.location}` : ''}
                      <span className="text-ink-muted">
                        {' '}
                        · {item.source === 'manual' ? 'Manual' : 'freehire'} ·{' '}
                        <span className="tabular-nums">
                          {formatShortDate(item.postedAt ?? item.discoveredAt, ownerTz)}
                        </span>
                      </span>
                    </p>
                  </div>

                  <div
                    className={`flex shrink-0 items-center gap-2 ${isPipeline ? 'max-md:max-w-36 max-md:flex-wrap max-md:justify-end max-md:gap-1' : ''}`}
                  >
                    {item.isStale ? (
                      <span className="rounded-sm bg-warning-tint px-1.5 py-0.5 text-label font-medium text-warning">
                        Stale
                      </span>
                    ) : null}

                    {item.latestScore ? (
                      <span
                        title={item.latestScore.rubricLabel}
                        className={`rounded-sm px-1.5 py-0.5 font-mono text-label font-semibold tabular-nums ${getScoreToneClasses(item.latestScore.score)}`}
                      >
                        {item.latestScore.score}
                      </span>
                    ) : item.scoringStatus === 'failed' ? (
                      <span className="rounded-sm bg-danger-tint px-1.5 py-0.5 text-label font-medium text-danger">
                        Failed
                      </span>
                    ) : (
                      <span className="rounded-sm bg-surface-subtle px-1.5 py-0.5 text-label text-ink-muted">
                        Pending
                      </span>
                    )}

                    <span
                      className={`${isPipeline ? '' : 'hidden sm:inline-block'} rounded-sm px-1.5 py-0.5 text-label font-medium ${getStatusToneClasses(item.application.status)}`}
                    >
                      {formatStatusLabel(item.application.status)}
                    </span>

                    {item.application.followUpDate ? (
                      <span
                        className={`${isPipeline ? 'max-md:w-full max-md:text-right' : 'hidden md:inline-block'} font-mono text-label tabular-nums ${
                          overdue ? 'font-medium text-warning' : 'text-ink-secondary'
                        }`}
                      >
                        {isPipeline && overdue ? (
                          <span className="font-sans md:hidden">Overdue </span>
                        ) : null}
                        {item.application.followUpDate}
                      </span>
                    ) : null}

                    {isMatches ? (
                      <div className="flex items-center gap-1 opacity-80 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          aria-label={`Save ${item.title}`}
                          disabled={quickPatchMutation.isPending}
                          onClick={() =>
                            quickPatchMutation.mutate({ jobId: item.id, status: 'saved' })
                          }
                          className="rounded-md p-1.5 text-ink-secondary hover:bg-surface hover:text-accent disabled:opacity-40"
                        >
                          <Bookmark className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Dismiss ${item.title}`}
                          disabled={quickPatchMutation.isPending}
                          onClick={() =>
                            quickPatchMutation.mutate({ jobId: item.id, status: 'dismissed' })
                          }
                          className="rounded-md p-1.5 text-ink-secondary hover:bg-surface hover:text-danger disabled:opacity-40"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {total > PAGE_SIZE || filters.offset > 0 ? (
        <div className="flex items-center justify-between text-label text-ink-secondary">
          <span className="tabular-nums">
            Showing {items.length === 0 ? 0 : filters.offset + 1}–{filters.offset + items.length} of{' '}
            {total}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={filters.offset === 0}
              onClick={() => updateFilters({ offset: Math.max(0, filters.offset - PAGE_SIZE) })}
              className="rounded-md border border-border-strong bg-surface px-2.5 py-1 font-medium text-ink hover:bg-surface-subtle disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={filters.offset + PAGE_SIZE >= total}
              onClick={() => updateFilters({ offset: filters.offset + PAGE_SIZE })}
              className="rounded-md border border-border-strong bg-surface px-2.5 py-1 font-medium text-ink hover:bg-surface-subtle disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}

      <JobDetailDrawer
        jobId={selectedJobId}
        resumes={resumes}
        onClose={() => setSelectedJobId(null)}
      />

      {!isDemo ? (
        <PasteJdModal
          isOpen={isPasteOpen}
          onClose={() => setIsPasteOpen(false)}
          onSubmitted={handlePasteSubmitted}
        />
      ) : null}
    </div>
  );
}
