# Runs UI Plan

1. Implement `apps/web/src/features/runs/RunsPage.tsx` using `apiRequest` and TanStack Query with `['runs']` query key, `2s` conditional `refetchInterval`, transition-to-terminal invalidation of `['jobs']`, `['summary']`, and `['runs']`, `Run Search` and `Retry failed scoring` actions, `tabular-nums` count/token table, and plain-text error excerpts.
2. Export `RunsPage` from `apps/web/src/features/runs/index.ts`.
3. Add `apps/web/src/features/runs/RunsPage.test.tsx` covering empty/loading/error states, starting a manual run, starting retry-failed, `409` conflict display, `2s` polling stopping on terminal status with cache invalidation, and plain-text escaping of error excerpts.
