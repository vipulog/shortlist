import '@testing-library/jest-dom/vitest';
import type { PreferencesDto, ResumeDto } from '@shortlist/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResumesSection } from './ResumesSection.js';

const DEFAULT_PREFS: PreferencesDto = {
  targetSearchPhrases: [],
  country: 'in',
  excludedTitleWords: [],
  freehireSourceTypes: ['ats', 'company'],
  freehireOpenWithinDays: 14,
  freehireCountriesOnly: false,
  updatedAt: '2026-12-28T10:00:00.000Z',
  runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
  resumeLimits: {
    maxResumes: 5,
    maxResumeBytes: 5_242_880,
    maxResumePages: 10,
    maxResumeChars: 6000,
  },
};

const SAMPLE_RESUME: ResumeDto = {
  id: '11111111-1111-4111-8111-111111111111',
  label: 'Backend Resume',
  originalFilename: 'backend.pdf',
  sha256: 'a'.repeat(64),
  byteSize: 2048,
  extractedText: 'Jane Doe jane@example.com Experience in Node.js and PostgreSQL.',
  scrubbedText: 'Jane Doe [email removed] Experience in Node.js and PostgreSQL.',
  createdAt: '2026-12-28T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderResumesSection() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ResumesSection />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ResumesSection', () => {
  it('shows contact-info-redacted preview and raw extracted text toggle', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        return jsonResponse([SAMPLE_RESUME]);
      }),
    );

    renderResumesSection();
    expect(await screen.findByText('Backend Resume')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(
      screen.getByText('Contact-info-redacted preview (sent to scoring with closing tags escaped)'),
    ).toBeInTheDocument();
    expect(screen.getByText(SAMPLE_RESUME.scrubbedText)).toBeInTheDocument();
    expect(screen.getByText(/not full PII anonymization/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Extracted' }));
    expect(screen.getByText(SAMPLE_RESUME.extractedText)).toBeInTheDocument();
  });

  it('displays 422 poor-ATS upload errors cleanly as plain text', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === '/api/preferences') {
          return jsonResponse(DEFAULT_PREFS);
        }
        if (init?.method === 'POST') {
          return jsonResponse(
            {
              error: {
                code: 'UNPROCESSABLE_ENTITY',
                message:
                  'This PDF contains fewer than 200 readable characters and likely has poor ATS support.',
              },
            },
            422,
          );
        }
        return jsonResponse([]);
      }),
    );

    renderResumesSection();
    await screen.findByText(/No resumes uploaded yet/i);
    await screen.findByText('0 / 5');

    await user.type(screen.getByLabelText('Resume label'), 'Scanned CV');
    const file = new File(['%PDF-1.4\nempty'], 'scan.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('PDF file'), file);
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/poor ATS support/i);
  });

  it('requires confirmation modal before deleting a resume', async () => {
    const user = userEvent.setup();
    let deleted = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/preferences') {
        return jsonResponse(DEFAULT_PREFS);
      }
      if (init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      return jsonResponse(deleted ? [] : [SAMPLE_RESUME]);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderResumesSection();
    await screen.findByText('Backend Resume');

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ method: 'DELETE' }),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete resume' }),
    );
    expect(await screen.findByText(/No resumes uploaded yet/i)).toBeInTheDocument();
  });

  it('gates uploads and updates copy using resumeLimits.maxResumes from preferences', async () => {
    const secondResume: ResumeDto = {
      ...SAMPLE_RESUME,
      id: '22222222-2222-4222-8222-222222222222',
      label: 'Platform Resume',
      originalFilename: 'platform.pdf',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/preferences') {
          return jsonResponse({
            ...DEFAULT_PREFS,
            resumeLimits: { ...DEFAULT_PREFS.resumeLimits, maxResumes: 2 },
          });
        }
        return jsonResponse([SAMPLE_RESUME, secondResume]);
      }),
    );

    renderResumesSection();

    expect(await screen.findByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByText(/Upload up to 2 text-based PDFs/i)).toBeInTheDocument();
    expect(screen.getByText(/Maximum of 2 resumes reached/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Resume label')).toBeDisabled();
    expect(screen.getByLabelText('PDF file')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Upload PDF' })).toBeDisabled();
  });

  it('shows API error details, disables upload, and retries when resume limits fail with an API error', async () => {
    const user = userEvent.setup();
    let prefsCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/preferences') {
          prefsCalls += 1;
          if (prefsCalls === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Prefs unavailable' } },
              500,
            );
          }
          return jsonResponse({
            ...DEFAULT_PREFS,
            resumeLimits: { ...DEFAULT_PREFS.resumeLimits, maxResumes: 3 },
          });
        }
        return jsonResponse([]);
      }),
    );

    renderResumesSection();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load resume limits: Prefs unavailable',
    );
    expect(
      screen.getByText('Uploads are disabled until resume limits can be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getByText('0 / —')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload PDF' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('0 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload PDF' })).toBeEnabled();
    expect(prefsCalls).toBe(2);
  });

  it('shows offline/network guidance when resume limits fail with a network error', async () => {
    const user = userEvent.setup();
    let prefsCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/preferences') {
          prefsCalls += 1;
          if (prefsCalls === 1) {
            throw new TypeError('Failed to fetch');
          }
          return jsonResponse({
            ...DEFAULT_PREFS,
            resumeLimits: { ...DEFAULT_PREFS.resumeLimits, maxResumes: 4 },
          });
        }
        return jsonResponse([]);
      }),
    );

    renderResumesSection();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load resume limits. You appear to be offline or the server is unreachable.',
    );
    expect(
      screen.getByText('Uploads are disabled until resume limits can be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload PDF' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('0 / 4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload PDF' })).toBeEnabled();
    expect(prefsCalls).toBe(2);
  });

  it('falls back to a generic limits error message for non-network parse errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/preferences') {
          throw new SyntaxError('Unexpected token < in JSON');
        }
        return jsonResponse([]);
      }),
    );

    renderResumesSection();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load resume limits.');
    expect(alert).not.toHaveTextContent(/offline|Unexpected token/i);
  });

  it('surfaces an inline upload error instead of returning silently when limits failed to load', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/preferences') {
        throw new TypeError('Failed to fetch');
      }
      return jsonResponse([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderResumesSection();

    await screen.findByText('Uploads are disabled until resume limits can be loaded.');
    const form = screen.getByRole('button', { name: 'Upload PDF' }).closest('form');
    if (!form) {
      throw new Error('Upload form not found');
    }
    fireEvent.submit(form);

    expect(within(form).getByRole('alert')).toHaveTextContent(
      'Cannot upload right now because resume limits could not be loaded. Use Retry above and try again.',
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/resumes',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('surfaces an inline upload error when submitting while resume limits are still loading', async () => {
    let resolvePrefs: ((response: Response) => void) | undefined;
    const prefsPromise = new Promise<Response>((resolve) => {
      resolvePrefs = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/preferences') {
        return prefsPromise;
      }
      return jsonResponse([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderResumesSection();

    expect(
      await screen.findByText('Loading resume limits… Uploads will be enabled once loaded.'),
    ).toBeInTheDocument();
    const form = screen.getByRole('button', { name: 'Upload PDF' }).closest('form');
    if (!form) {
      throw new Error('Upload form not found');
    }
    fireEvent.submit(form);

    expect(within(form).getByRole('alert')).toHaveTextContent(
      'Cannot upload yet while resume limits are loading. Try again in a moment.',
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/resumes',
      expect.objectContaining({ method: 'POST' }),
    );

    resolvePrefs?.(jsonResponse(DEFAULT_PREFS));
    expect(await screen.findByText('0 / 5')).toBeInTheDocument();
  });

  it('surfaces an inline upload error instead of returning silently when at the resume limit', async () => {
    const secondResume: ResumeDto = {
      ...SAMPLE_RESUME,
      id: '22222222-2222-4222-8222-222222222222',
      label: 'Platform Resume',
      originalFilename: 'platform.pdf',
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/preferences') {
        return jsonResponse({
          ...DEFAULT_PREFS,
          resumeLimits: { ...DEFAULT_PREFS.resumeLimits, maxResumes: 2 },
        });
      }
      return jsonResponse([SAMPLE_RESUME, secondResume]);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderResumesSection();

    expect(await screen.findByText('2 / 2')).toBeInTheDocument();
    const form = screen.getByRole('button', { name: 'Upload PDF' }).closest('form');
    if (!form) {
      throw new Error('Upload form not found');
    }
    fireEvent.submit(form);

    expect(within(form).getByRole('alert')).toHaveTextContent(
      'Maximum of 2 resumes reached. Delete or replace an existing resume before uploading another.',
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/resumes',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('shows custom resume limits in upload guidance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/preferences') {
          return jsonResponse({
            ...DEFAULT_PREFS,
            resumeLimits: {
              maxResumes: 4,
              maxResumeBytes: 2_621_440,
              maxResumePages: 1,
              maxResumeChars: 8500,
            },
          });
        }
        return jsonResponse([]);
      }),
    );

    renderResumesSection();

    expect(
      await screen.findByText(
        'Upload up to 4 text-based PDFs (2.50 MB, 1 page max). Contact info is redacted and text is capped at 8,500 characters before scoring.',
      ),
    ).toBeInTheDocument();
  });
});
