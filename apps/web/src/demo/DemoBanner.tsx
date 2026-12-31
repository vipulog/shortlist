import { ArrowUpRight, RotateCcw } from 'lucide-react';

export function DemoBanner() {
  return (
    <aside
      aria-label="Demo workspace"
      className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-lg border border-accent/20 bg-accent-tint px-4 py-2.5 text-dense"
    >
      <p className="text-ink-secondary">
        <strong className="mr-2 font-semibold text-accent">Demo workspace</strong>
        Fictional jobs and sample scores. Refreshing clears your changes.
      </p>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2.5 font-medium hover:bg-surface-subtle"
        >
          <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" /> Reset demo
        </button>
        <a
          href="https://github.com/vipulog/shortlist#setup"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1 font-medium text-accent hover:underline"
        >
          Self-host Shortlist <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>
    </aside>
  );
}
