import type { AuthMe } from '@shortlist/contracts';
import { useQuery } from '@tanstack/react-query';
import { ApiClientError, apiRequest } from './api-client.js';

export const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const;
export const AUTH_ME_STALE_TIME_MS = 5 * 60 * 1000;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
    return false;
  }
  return failureCount < 1;
}

export function useOwnerTz(): string | undefined {
  const meQuery = useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: () => apiRequest<AuthMe>('/api/auth/me'),
    staleTime: AUTH_ME_STALE_TIME_MS,
  });
  const tz = meQuery.data?.ownerTz;
  if (typeof tz !== 'string') {
    return undefined;
  }
  const trimmed = tz.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function createDateFormatter(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions,
  timeZone?: string,
): Intl.DateTimeFormat {
  if (timeZone) {
    try {
      return new Intl.DateTimeFormat(locale, { ...options, timeZone });
    } catch {
      return new Intl.DateTimeFormat(locale, options);
    }
  }
  return new Intl.DateTimeFormat(locale, options);
}

export function getTodayIsoInTimeZone(timeZone?: string, now: Date = new Date()): string {
  const parts = createDateFormatter(
    'en-US',
    { year: 'numeric', month: '2-digit', day: '2-digit' },
    timeZone,
  ).formatToParts(now);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function formatIsoDateInTimeZone(iso: string, timeZone?: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return getTodayIsoInTimeZone(timeZone, parsed);
}

export function formatShortDateInTimeZone(
  iso: string | null | undefined,
  timeZone?: string,
): string {
  if (!iso) {
    return '—';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return createDateFormatter('en-US', { month: 'short', day: 'numeric' }, timeZone).format(parsed);
}

export function formatTimestampInTimeZone(iso: string, timeZone?: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return createDateFormatter(
    undefined,
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
    timeZone,
  ).format(parsed);
}
