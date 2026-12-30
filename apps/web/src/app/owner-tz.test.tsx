import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatIsoDateInTimeZone,
  formatShortDateInTimeZone,
  formatTimestampInTimeZone,
  getTodayIsoInTimeZone,
  useOwnerTz,
} from './owner-tz.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('owner-tz formatting helpers', () => {
  it('formats calendar dates and short dates using the provided IANA timezone', () => {
    const instant = new Date('2027-01-01T20:00:00.000Z');
    expect(getTodayIsoInTimeZone('Asia/Kolkata', instant)).toBe('2027-01-02');
    expect(getTodayIsoInTimeZone('UTC', instant)).toBe('2027-01-01');
    expect(formatIsoDateInTimeZone('2027-01-01T20:00:00.000Z', 'Asia/Kolkata')).toBe('2027-01-02');
    expect(formatIsoDateInTimeZone('2027-01-01T20:00:00.000Z', 'UTC')).toBe('2027-01-01');
    expect(formatShortDateInTimeZone('2027-01-01T20:00:00.000Z', 'Asia/Kolkata')).toBe('Jan 2');
    expect(formatShortDateInTimeZone('2027-01-01T20:00:00.000Z', 'UTC')).toBe('Jan 1');
    expect(formatShortDateInTimeZone(null, 'UTC')).toBe('—');
  });

  it('formats timestamps differently across timezones and tolerates invalid timezones', () => {
    const ist = formatTimestampInTimeZone('2027-01-01T20:00:00.000Z', 'Asia/Kolkata');
    const utc = formatTimestampInTimeZone('2027-01-01T20:00:00.000Z', 'UTC');
    expect(ist).not.toBe(utc);
    expect(ist).toContain('Jan 2');
    expect(utc).toContain('Jan 1');
    expect(() =>
      getTodayIsoInTimeZone('Invalid/Zone', new Date('2027-01-01T20:00:00.000Z')),
    ).not.toThrow();
  });

  it('loads ownerTz from /api/auth/me via shared query key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              userId: 1,
              email: 'owner@example.com',
              llmConfigured: true,
              ownerTz: 'Asia/Kolkata',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useOwnerTz(), { wrapper });
    await waitFor(() => {
      expect(result.current).toBe('Asia/Kolkata');
    });
  });

  it('refetches /api/auth/me on remount after a transient error', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(
            JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Transient error' } }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            userId: 1,
            email: 'owner@example.com',
            llmConfigured: true,
            ownerTz: 'Asia/Kolkata',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const first = renderHook(() => useOwnerTz(), { wrapper });
    await waitFor(() => {
      expect(calls).toBe(1);
    });
    first.unmount();

    const second = renderHook(() => useOwnerTz(), { wrapper });
    await waitFor(() => {
      expect(second.result.current).toBe('Asia/Kolkata');
    });
    expect(calls).toBe(2);
  });
});
