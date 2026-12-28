import type { ViewsSummaryDto } from '@shortlist/contracts';
import { Link } from 'react-router';

export type SummaryStripProps = {
  summary: ViewsSummaryDto | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry?: () => void;
};

function getRunBadgeClasses(status: NonNullable<ViewsSummaryDto['lastRun']>['status']): string {
  switch (status) {
    case 'completed':
      return 'bg-positive-tint text-positive';
    case 'partial':
      return 'bg-warning-tint text-warning';
    case 'failed':
      return 'bg-danger-tint text-danger';
    case 'running':
      return 'bg-info-tint text-info';
  }
}

export function SummaryStrip({ summary, isLoading, isError, onRetry }: SummaryStripProps) {
  if (isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger bg-danger-tint px-4 py-2.5 text-dense text-danger">
        <span>Unable to load workspace summary.</span>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-md border border-danger/40 bg-surface px-2.5 py-1 text-label font-medium text-danger hover:bg-danger-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Retry
          </button>
        ) : null}
      </div>
    );
  }

  if (isLoading || !summary) {
    return (
      <div
        aria-label="Loading summary"
        className="grid min-h-[44px] grid-cols-2 divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        {['Overdue', 'Interviews', 'Unreviewed', 'Last run'].map((label) => (
          <div key={label} className="flex items-center justify-between px-4 py-2.5">
            <span className="text-label text-ink-muted">{label}</span>
            <span className="h-4 w-8 animate-pulse rounded-sm bg-surface-subtle" />
          </div>
        ))}
      </div>
    );
  }

  const overdueTone = summary.overdueFollowUps > 0 ? 'text-warning' : 'text-ink';
  const interviewTone = summary.activeInterviews > 0 ? 'text-info' : 'text-ink';

  return (
    <nav
      aria-label="Workspace summary"
      className="grid min-h-[44px] grid-cols-2 divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0"
    >
      <Link
        to="/pipeline"
        className="flex items-center justify-between gap-3 px-4 py-2.5 text-dense transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <span className="text-label text-ink-secondary">Overdue follow-ups</span>
        <span className={`font-mono text-label font-semibold tabular-nums ${overdueTone}`}>
          {summary.overdueFollowUps}
        </span>
      </Link>

      <Link
        to="/pipeline"
        className="flex items-center justify-between gap-3 px-4 py-2.5 text-dense transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <span className="text-label text-ink-secondary">Active interviews</span>
        <span className={`font-mono text-label font-semibold tabular-nums ${interviewTone}`}>
          {summary.activeInterviews}
        </span>
      </Link>

      <Link
        to="/matches"
        className="flex items-center justify-between gap-3 px-4 py-2.5 text-dense transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <span className="text-label text-ink-secondary">Unreviewed matches</span>
        <span className="font-mono text-label font-semibold text-ink tabular-nums">
          {summary.unreviewedMatches}
        </span>
      </Link>

      <Link
        to="/runs"
        className="flex items-center justify-between gap-3 px-4 py-2.5 text-dense transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <span className="text-label text-ink-secondary">Last run</span>
        {summary.lastRun ? (
          <span
            className={`rounded-sm px-1.5 py-0.5 text-label font-medium capitalize ${getRunBadgeClasses(summary.lastRun.status)}`}
          >
            {summary.lastRun.status}
          </span>
        ) : (
          <span className="text-label text-ink-muted">None</span>
        )}
      </Link>
    </nav>
  );
}
