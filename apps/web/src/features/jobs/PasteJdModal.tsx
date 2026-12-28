import type { JobDetailDto } from '@shortlist/contracts';
import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiClientError, apiRequest } from '../../app/api-client.js';
import { isSafeHttpUrl } from './format.js';

export type PasteJdModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onSubmitted: (job: JobDetailDto) => void;
};

type FormErrors = {
  title?: string;
  company?: string;
  jdText?: string;
  canonicalUrl?: string;
  form?: string;
};

export function PasteJdModal({ isOpen, onClose, onSubmitted }: PasteJdModalProps) {
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [location, setLocation] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [jdText, setJdText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) {
    return null;
  }

  function resetForm() {
    setTitle('');
    setCompany('');
    setLocation('');
    setCanonicalUrl('');
    setJdText('');
    setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: FormErrors = {};
    const trimmedTitle = title.trim();
    const trimmedCompany = company.trim();
    const trimmedJd = jdText.trim();
    const trimmedUrl = canonicalUrl.trim();
    const trimmedLocation = location.trim();

    if (!trimmedTitle) {
      nextErrors.title = 'Title is required.';
    }
    if (!trimmedCompany) {
      nextErrors.company = 'Company is required.';
    }
    if (!trimmedJd) {
      nextErrors.jdText = 'Job description is required.';
    }
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      nextErrors.canonicalUrl = 'Enter a valid http:// or https:// URL.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);
    try {
      const payload: {
        title: string;
        company: string;
        jdText: string;
        location?: string;
        canonicalUrl?: string;
      } = {
        title: trimmedTitle,
        company: trimmedCompany,
        jdText: trimmedJd,
      };
      if (trimmedLocation) {
        payload.location = trimmedLocation;
      }
      if (trimmedUrl) {
        payload.canonicalUrl = trimmedUrl;
      }

      const job = await apiRequest<JobDetailDto>('/api/jobs/manual', {
        method: 'POST',
        body: payload,
      });
      resetForm();
      onSubmitted(job);
    } catch (error) {
      if (error instanceof ApiClientError) {
        const mapped: FormErrors = { form: error.message };
        if (error.fieldErrors?.['title']?.[0]) {
          mapped.title = error.fieldErrors['title'][0];
        }
        if (error.fieldErrors?.['company']?.[0]) {
          mapped.company = error.fieldErrors['company'][0];
        }
        if (error.fieldErrors?.['jdText']?.[0]) {
          mapped.jdText = error.fieldErrors['jdText'][0];
        }
        if (error.fieldErrors?.['canonicalUrl']?.[0]) {
          mapped.canonicalUrl = error.fieldErrors['canonicalUrl'][0];
        }
        setErrors(mapped);
      } else {
        setErrors({ form: 'Failed to save job description. Please try again.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/25 p-4"
      onClick={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-jd-title"
        className="w-full max-w-xl rounded-lg border border-border bg-surface shadow-[var(--shadow-popover)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 id="paste-jd-title" className="text-section-title font-semibold text-ink">
              Paste JD
            </h2>
            <p className="text-label text-ink-secondary">
              Add a posting directly. Manual entries bypass title exclusions.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            disabled={isSubmitting}
            onClick={onClose}
            className="rounded-md p-1.5 text-ink-secondary hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4" noValidate>
          {errors.form ? (
            <div
              role="alert"
              className="rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger"
            >
              {errors.form}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="manual-job-title" className="block text-label font-medium text-ink">
                Title
              </label>
              <input
                id="manual-job-title"
                name="title"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                className="mt-1 h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                placeholder="Backend Engineer"
              />
              {errors.title ? <p className="mt-1 text-label text-danger">{errors.title}</p> : null}
            </div>

            <div>
              <label htmlFor="manual-job-company" className="block text-label font-medium text-ink">
                Company
              </label>
              <input
                id="manual-job-company"
                name="company"
                type="text"
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                required
                className="mt-1 h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                placeholder="Acme Corp"
              />
              {errors.company ? (
                <p className="mt-1 text-label text-danger">{errors.company}</p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="manual-job-location"
                className="block text-label font-medium text-ink"
              >
                Location <span className="text-ink-muted">(optional)</span>
              </label>
              <input
                id="manual-job-location"
                name="location"
                type="text"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                placeholder="Bengaluru / Remote"
              />
            </div>

            <div>
              <label htmlFor="manual-job-url" className="block text-label font-medium text-ink">
                Posting URL <span className="text-ink-muted">(optional)</span>
              </label>
              <input
                id="manual-job-url"
                name="canonicalUrl"
                type="url"
                value={canonicalUrl}
                onChange={(event) => setCanonicalUrl(event.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                placeholder="https://company.com/jobs/123"
              />
              {errors.canonicalUrl ? (
                <p className="mt-1 text-label text-danger">{errors.canonicalUrl}</p>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor="manual-job-jd" className="block text-label font-medium text-ink">
              Job description
            </label>
            <textarea
              id="manual-job-jd"
              name="jdText"
              value={jdText}
              onChange={(event) => setJdText(event.target.value)}
              required
              rows={8}
              className="mt-1 min-h-[180px] w-full rounded-md border border-border-strong bg-surface p-3 text-body leading-relaxed text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              placeholder="Paste the full plain-text job description..."
            />
            {errors.jdText ? <p className="mt-1 text-label text-danger">{errors.jdText}</p> : null}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-dense font-medium text-ink hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-md bg-accent px-3 py-1.5 text-dense font-medium text-surface hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
            >
              {isSubmitting ? 'Saving...' : 'Save posting'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
