import '@testing-library/jest-dom/vitest';
import type { ResumeDto } from '@shortlist/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResumesSection } from './ResumesSection.js';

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
      vi.fn(
        async () =>
          new Response(JSON.stringify([SAMPLE_RESUME]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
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
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              error: {
                code: 'UNPROCESSABLE_ENTITY',
                message:
                  'This PDF contains fewer than 200 readable characters and likely has poor ATS support.',
              },
            }),
            { status: 422, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderResumesSection();
    await screen.findByText(/No resumes uploaded yet/i);

    await user.type(screen.getByLabelText('Resume label'), 'Scanned CV');
    const file = new File(['%PDF-1.4\nempty'], 'scan.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('PDF file'), file);
    await user.click(screen.getByRole('button', { name: 'Upload PDF' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/poor ATS support/i);
  });

  it('requires confirmation modal before deleting a resume', async () => {
    const user = userEvent.setup();
    let deleted = false;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify(deleted ? [] : [SAMPLE_RESUME]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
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
});
