import type { ReactNode } from 'react';

export type AuthCardProps = {
  title: string;
  subtitle: string;
  statusError?: string | null;
  onRetryStatus?: () => void;
  formError?: string | null;
  children: ReactNode;
};

export function AuthCard({
  title,
  subtitle,
  statusError,
  onRetryStatus,
  formError,
  children,
}: AuthCardProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 text-ink">
      <section className="w-full max-w-[400px] rounded-lg border border-border bg-surface p-6">
        <header>
          <p className="text-label font-medium text-ink-muted">Shortlist</p>
          <h1 className="mt-1 text-page-title font-semibold text-ink">{title}</h1>
          <p className="mt-2 text-body text-ink-secondary">{subtitle}</p>
        </header>

        {statusError ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
          >
            <p>{statusError}</p>
            {onRetryStatus ? (
              <button
                type="button"
                onClick={onRetryStatus}
                className="mt-2 inline-flex h-8 items-center rounded-md border border-danger/40 bg-surface px-3 text-label font-medium text-danger hover:bg-danger-tint"
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}

        {formError ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
          >
            {formError}
          </div>
        ) : null}

        {children}
      </section>
    </main>
  );
}
