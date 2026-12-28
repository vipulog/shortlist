import type { ApplicationStatus, ApplicationView } from '@shortlist/contracts';

export const VIEW_META: Readonly<
  Record<
    ApplicationView,
    {
      title: string;
      subtitle: string;
      emptyTitle: string;
      emptyDescription: string;
    }
  >
> = {
  matches: {
    title: 'Matches',
    subtitle: 'Unreviewed postings awaiting triage.',
    emptyTitle: 'No unreviewed matches',
    emptyDescription: 'Paste a job description or run discovery from Runs to add new postings.',
  },
  saved: {
    title: 'Saved',
    subtitle: 'Shortlisted roles queued for application.',
    emptyTitle: 'No saved roles',
    emptyDescription: 'Save promising postings from Matches to review and apply later.',
  },
  pipeline: {
    title: 'Pipeline',
    subtitle: 'Active applications across screening, interview, and offer.',
    emptyTitle: 'No active applications',
    emptyDescription: 'Move a role to Applied, Screening, Interview, or Offer to track it here.',
  },
  archive: {
    title: 'Archive',
    subtitle: 'Closed and dismissed postings kept suppressed from repeat runs.',
    emptyTitle: 'Archive is empty',
    emptyDescription: 'Dismissed, rejected, withdrawn, and accepted roles appear here.',
  },
};

const STATUS_LABELS: Readonly<Record<ApplicationStatus, string>> = {
  new: 'New',
  saved: 'Saved',
  dismissed: 'Dismissed',
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  rejected: 'Rejected',
  ghosted: 'Ghosted',
};

export function formatStatusLabel(status: ApplicationStatus): string {
  return STATUS_LABELS[status];
}

export function isSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getScoreToneClasses(score: number): string {
  if (score >= 75) {
    return 'bg-positive-tint text-positive';
  }
  if (score >= 50) {
    return 'bg-info-tint text-info';
  }
  return 'bg-surface-muted text-ink-secondary';
}

export function getStatusToneClasses(status: ApplicationStatus): string {
  switch (status) {
    case 'accepted':
      return 'bg-positive-tint text-positive';
    case 'screening':
    case 'interview':
    case 'offer':
      return 'bg-info-tint text-info';
    case 'saved':
    case 'applied':
      return 'bg-accent-tint text-accent';
    case 'dismissed':
    case 'declined':
    case 'withdrawn':
    case 'rejected':
    case 'ghosted':
      return 'bg-surface-subtle text-ink-muted';
    case 'new':
    default:
      return 'bg-surface-subtle text-ink-secondary';
  }
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

export function getLocalTodayIso(now: Date = new Date()): string {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isFollowUpOverdue(
  followUpDate: string | null,
  todayIso: string = getLocalTodayIso(),
): boolean {
  if (!followUpDate) {
    return false;
  }
  return followUpDate < todayIso;
}
