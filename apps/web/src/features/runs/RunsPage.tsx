import { isDemo } from '../../app/mode.js';
import {
  splitTruncationSentinel,
  type FreehireSourceType,
  type IngestRunCreatedDto,
  type IngestRunDto,
  type IngestStatus,
  type PreferencesDto,
} from '@shortlist/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, RefreshCw, RotateCcw } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiClientError, apiRequest } from '../../app/api-client.js';
import { formatTimestampInTimeZone, useOwnerTz } from '../../app/owner-tz.js';

const POLL_INTERVAL_MS = 2000;

const SOURCE_TYPE_SHORT_LABELS: Record<FreehireSourceType, string> = {
  ats: 'ATS',
  company: 'Company',
  aggregator: 'Aggregators',
};

const STATUS_BADGE_CLASSES: Record<IngestStatus, string> = {
  running: 'bg-info-tint text-info',
  completed: 'bg-positive-tint text-positive',
  partial: 'bg-warning-tint text-warning',
  failed: 'bg-danger-tint text-danger',
};

const STATUS_LABELS: Record<IngestStatus, string> = {
  running: 'Running',
  completed: 'Completed',
  partial: 'Partial',
  failed: 'Failed',
};

const TRIGGER_LABELS: Record<IngestRunDto['trigger'], string> = {
  manual: 'Search & score',
  retry_failed: 'Retry failed',
};

function formatNumber(value: number): string {
  return value.toLocaleString();
}

function hasTruncatedProviderRequest(run: IngestRunDto): boolean {
  return run.providerRequests.some((entry) => {
    const returned = entry['returned'];
    const total = entry['total'];
    const offset = entry['offset'];
    if (typeof returned !== 'number' || typeof total !== 'number') {
      return false;
    }
    const startOffset = typeof offset === 'number' ? offset : 0;
    return startOffset + returned < total;
  });
}

export function RunsPage() {
  const ownerTz = useOwnerTz();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const wasRunningRef = useRef(false);

  const runsQuery = useQuery({
    queryKey: ['runs'],
    queryFn: () => apiRequest<IngestRunDto[]>('/api/ingest/runs'),
    refetchInterval: (query) =>
      query.state.data?.some((run) => run.status === 'running') ? POLL_INTERVAL_MS : false,
  });

  const preferencesQuery = useQuery({
    queryKey: ['preferences'],
    queryFn: () => apiRequest<PreferencesDto>('/api/preferences'),
  });

  const runs = runsQuery.data;
  const preferences = preferencesQuery.data;
  const hasRunning = Boolean(runs?.some((run) => run.status === 'running'));

  useEffect(() => {
    const transitionedToTerminal = wasRunningRef.current && !hasRunning && runs !== undefined;
    wasRunningRef.current = hasRunning;
    if (transitionedToTerminal) {
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['summary'] });
      void queryClient.invalidateQueries({ queryKey: ['runs'] });
    }
  }, [hasRunning, queryClient, runs]);

  const manualRunMutation = useMutation({
    mutationFn: () => apiRequest<IngestRunCreatedDto>('/api/ingest/runs', { method: 'POST' }),
    onMutate: () => setActionError(null),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['runs'] });
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Failed to start discovery run.',
      );
    },
  });

  const retryFailedMutation = useMutation({
    mutationFn: () =>
      apiRequest<IngestRunCreatedDto>('/api/ingest/runs/retry-failed', { method: 'POST' }),
    onMutate: () => setActionError(null),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['runs'] });
    },
    onError: (error) => {
      setActionError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Failed to start retry run.',
      );
    },
  });

  const isBusy = hasRunning || manualRunMutation.isPending || retryFailedMutation.isPending;

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-page-title font-semibold text-ink">Runs</h1>
          <p className="mt-1 text-dense text-ink-secondary">
            {isDemo
              ? 'Sample discovery history. Live searches and scoring are off in the demo.'
              : 'Discovery searches, scoring drains, token totals, and error logs.'}
          </p>
        </div>

        {!isDemo ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => manualRunMutation.mutate()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-dense font-medium text-surface transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Run Search
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => retryFailedMutation.mutate()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3 text-dense font-medium text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry failed scoring
            </button>
          </div>
        ) : null}
      </header>

      {preferences ? (
        <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface lg:min-h-[44px] lg:flex-row lg:items-stretch lg:divide-x lg:divide-y-0">
          <dl className="grid flex-1 sm:grid-cols-2 lg:flex lg:items-stretch">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 sm:border-r lg:border-b-0 lg:justify-start lg:gap-2">
              <dt className="text-label text-ink-secondary">Phrases</dt>
              <dd className="font-mono text-label font-semibold text-ink tabular-nums">
                {formatNumber(preferences.targetSearchPhrases.length)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 lg:flex-1 lg:border-b-0 lg:border-r lg:justify-start lg:gap-2">
              <dt className="text-label text-ink-secondary">Sources</dt>
              <dd className="truncate text-label font-medium text-ink">
                {preferences.freehireSourceTypes
                  .map((source) => SOURCE_TYPE_SHORT_LABELS[source])
                  .join(', ')}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 sm:border-r sm:border-b-0 lg:justify-start lg:gap-2">
              <dt className="text-label text-ink-secondary">Window</dt>
              <dd className="whitespace-nowrap font-mono text-label font-medium text-ink tabular-nums">
                {preferences.freehireOpenWithinDays}{' '}
                {preferences.freehireOpenWithinDays === 1 ? 'day' : 'days'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 lg:justify-start lg:gap-2">
              <dt className="whitespace-nowrap text-label text-ink-secondary">Run cap</dt>
              <dd className="whitespace-nowrap font-mono text-label font-medium text-ink tabular-nums">
                {formatNumber(preferences.runLimits.maxFetchedPerRun)} fetch
                <span
                  aria-hidden="true"
                  className="mx-1.5 font-sans font-normal text-border-strong"
                >
                  /
                </span>
                {formatNumber(preferences.runLimits.maxJobsScoredPerRun)} score
              </dd>
            </div>
          </dl>
          <Link
            to="/settings"
            className="flex items-center justify-center whitespace-nowrap px-4 py-2 text-label font-medium text-accent transition-colors hover:bg-surface-subtle hover:text-accent-hover focus-visible:-outline-offset-2 lg:py-2.5"
          >
            {isDemo ? 'View settings' : 'Edit settings'}
          </Link>
        </div>
      ) : preferencesQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger bg-danger-tint px-4 py-3 text-dense text-danger"
        >
          <p className="whitespace-pre-wrap">
            {preferencesQuery.error instanceof Error
              ? preferencesQuery.error.message
              : 'Could not load search preferences.'}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void preferencesQuery.refetch()}
              className="inline-flex h-8 items-center rounded-md border border-danger/40 bg-surface px-3 text-dense font-medium text-danger hover:bg-danger-tint"
            >
              Retry
            </button>
            <Link
              to="/settings"
              className="whitespace-nowrap text-dense font-medium text-accent transition-colors hover:text-accent-hover hover:underline"
            >
              {isDemo ? 'View settings' : 'Edit settings'}
            </Link>
          </div>
        </div>
      ) : null}

      {hasRunning ? (
        <div
          aria-live="polite"
          className="flex items-center gap-2 rounded-lg border border-info/30 bg-info-tint px-3 py-2 text-dense text-info"
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>A run is currently active. Updating every 2 seconds.</span>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="rounded-lg border border-danger bg-danger-tint px-4 py-3 text-dense text-danger"
        >
          <p className="whitespace-pre-wrap">{actionError}</p>
        </div>
      ) : null}

      {runsQuery.isLoading ? (
        <div
          aria-label="Loading runs"
          className="overflow-hidden rounded-lg border border-border bg-surface"
        >
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="flex h-14 items-center gap-4 border-b border-border px-4 last:border-b-0"
            >
              <div className="h-4 w-36 animate-pulse rounded-sm bg-surface-subtle" />
              <div className="h-5 w-20 animate-pulse rounded-sm bg-surface-subtle" />
              <div className="ml-auto h-4 w-48 animate-pulse rounded-sm bg-surface-subtle" />
            </div>
          ))}
        </div>
      ) : runsQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger bg-danger-tint px-4 py-3 text-dense text-danger"
        >
          <p className="whitespace-pre-wrap">
            {runsQuery.error instanceof Error
              ? runsQuery.error.message
              : 'Could not load ingestion runs.'}
          </p>
          <button
            type="button"
            onClick={() => void runsQuery.refetch()}
            className="inline-flex h-8 items-center rounded-md border border-danger/40 bg-surface px-3 text-dense font-medium text-danger hover:bg-danger-tint"
          >
            Retry
          </button>
        </div>
      ) : !runs || runs.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface px-6 py-10 text-center">
          <p className="mx-auto max-w-[420px] text-body text-ink-secondary">
            No discovery runs yet.
            {!isDemo ? ' Start a search to fetch matching postings and score pending jobs.' : null}
          </p>
          {!isDemo ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => manualRunMutation.mutate()}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-dense font-medium text-surface transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Run Search
            </button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[920px] border-collapse text-left text-dense">
            <thead>
              <tr className="border-b border-border bg-surface-subtle text-label font-medium uppercase tracking-wide text-ink-secondary">
                <th scope="col" className="px-4 py-2.5">
                  Run
                </th>
                <th scope="col" className="px-3 py-2.5">
                  Status
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Fetched
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Excluded
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Deduped
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Inserted
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Scored
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Failed
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Deferred
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  Tokens (in / out)
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const { items: errorItems, sentinelText } = splitTruncationSentinel(run.errors);
                return (
                  <Fragment key={run.id}>
                    <tr className="border-b border-border align-top transition-colors hover:bg-surface-subtle/60 last:border-b-0">
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink">{TRIGGER_LABELS[run.trigger]}</div>
                        <div className="mt-0.5 text-label tabular-nums text-ink-muted">
                          <span>{formatTimestampInTimeZone(run.startedAt, ownerTz)}</span>
                          {run.finishedAt ? (
                            <span> → {formatTimestampInTimeZone(run.finishedAt, ownerTz)}</span>
                          ) : null}
                        </div>
                        {run.phrases.length > 0 ? (
                          <div className="mt-1 max-w-[300px] whitespace-pre-wrap text-label text-ink-secondary">
                            {run.phrases.join(', ')}
                          </div>
                        ) : null}
                        {run.fetchCapped ? (
                          <div className="mt-1.5 inline-flex rounded-sm bg-info-tint px-1.5 py-0.5 text-label font-medium text-info">
                            {hasTruncatedProviderRequest(run)
                              ? 'Fetch cap reached — more matches available'
                              : 'Fetch cap reached'}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-sm px-1.5 py-0.5 text-label font-medium ${STATUS_BADGE_CLASSES[run.status]}`}
                        >
                          {STATUS_LABELS[run.status]}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink">
                        {formatNumber(run.counts.fetched)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink-secondary">
                        {formatNumber(run.counts.droppedExcluded)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink-secondary">
                        {formatNumber(run.counts.deduped)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink">
                        {formatNumber(run.counts.inserted)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink">
                        {formatNumber(run.counts.scored)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink">
                        {formatNumber(run.counts.failedScoring)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-label tabular-nums text-ink-secondary">
                        {formatNumber(run.counts.deferredBacklog)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-label tabular-nums text-ink">
                        <div>
                          {formatNumber(run.llmInputTokens)} / {formatNumber(run.llmOutputTokens)}
                        </div>
                        <div className="mt-0.5 font-sans text-label text-ink-muted">
                          {formatNumber(run.llmCalls)} {run.llmCalls === 1 ? 'call' : 'calls'}
                        </div>
                      </td>
                    </tr>
                    {run.errors.length > 0 ? (
                      <tr
                        className={`border-b border-border last:border-b-0 ${
                          run.status === 'failed' ? 'bg-danger-tint/40' : 'bg-warning-tint/40'
                        }`}
                      >
                        <td colSpan={10} className="px-4 py-2.5">
                          <div
                            className={`text-label font-medium tabular-nums ${
                              run.status === 'failed' ? 'text-danger' : 'text-warning'
                            }`}
                          >
                            {errorItems.length > 0
                              ? `Errors (${formatNumber(errorItems.length)})`
                              : 'Errors'}
                          </div>
                          {errorItems.length > 0 ? (
                            <ul className="mt-1 space-y-1 text-label text-ink">
                              {errorItems.map((err, index) => (
                                <li
                                  key={`${run.id}-err-${index}`}
                                  className="max-w-[68ch] whitespace-pre-wrap break-words font-mono"
                                >
                                  {err}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {sentinelText ? (
                            <p
                              className={`${errorItems.length > 0 ? 'mt-1.5' : 'mt-1'} text-label text-ink-muted`}
                            >
                              {sentinelText}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
