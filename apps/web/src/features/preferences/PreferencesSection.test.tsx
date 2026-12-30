import '@testing-library/jest-dom/vitest';
import type { PreferencesDto } from '@shortlist/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreferencesSection } from './PreferencesSection.js';

const INITIAL_PREFS: PreferencesDto = {
  targetSearchPhrases: ['backend engineer'],
  country: 'in',
  excludedTitleWords: ['intern'],
  freehireSourceTypes: ['ats', 'company'],
  freehireOpenWithinDays: 14,
  freehireCountriesOnly: false,
  updatedAt: '2026-12-28T10:00:00.000Z',
  runLimits: { maxFetchedPerRun: 500, maxJobsScoredPerRun: 50, maxPagesPerPhrase: 3 },
  resumeLimits: { maxResumes: 5, maxResumeBytes: 5_242_880, maxResumeChars: 6000 },
};

function renderPreferences() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PreferencesSection />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PreferencesSection', () => {
  it('loads preferences and saves updated phrases, exclusions, and source toggles', async () => {
    const user = userEvent.setup();
    let submittedBody: unknown;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          submittedBody = JSON.parse(String(init.body));
          return new Response(
            JSON.stringify({
              ...(submittedBody as object),
              updatedAt: '2026-12-28T11:00:00.000Z',
              runLimits: INITIAL_PREFS.runLimits,
              resumeLimits: INITIAL_PREFS.resumeLimits,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify(INITIAL_PREFS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    renderPreferences();
    const phrasesInput = await screen.findByLabelText('Target search phrases');
    expect(phrasesInput).toHaveValue('backend engineer');

    await user.clear(phrasesInput);
    await user.type(phrasesInput, 'go engineer\nplatform engineer');
    await user.click(screen.getByLabelText(/Aggregators/i));
    await user.click(screen.getByLabelText(/Restrict strictly to selected country/i));
    await user.click(screen.getByRole('button', { name: 'Save preferences' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Saved');
    expect(submittedBody).toEqual({
      targetSearchPhrases: ['go engineer', 'platform engineer'],
      country: 'in',
      excludedTitleWords: ['intern'],
      freehireSourceTypes: ['ats', 'company', 'aggregator'],
      freehireOpenWithinDays: 14,
      freehireCountriesOnly: true,
    });
  });

  it('prevents saving when all discovery source types are unchecked', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(INITIAL_PREFS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderPreferences();
    await screen.findByLabelText('Target search phrases');

    await user.click(screen.getByLabelText(/ATS boards/i));
    await user.click(screen.getByLabelText(/Company pages/i));
    await user.click(screen.getByRole('button', { name: 'Save preferences' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Fix the highlighted fields/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows dynamic fetch budget readout, overlap hint, aggregator warning, and opt-in non-dev exclusions', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ...INITIAL_PREFS,
              targetSearchPhrases: ['backend engineer', 'backend developer'],
              excludedTitleWords: ['Intern'],
              runLimits: {
                maxFetchedPerRun: 420,
                maxJobsScoredPerRun: 35,
                maxPagesPerPhrase: 2,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    renderPreferences();

    expect(
      await screen.findByText('2 phrases · up to 400 fetched/run · 35 scored/run'),
    ).toBeInTheDocument();
    expect(screen.getByText(/share the same base words/i)).toBeInTheDocument();
    expect(screen.getByText(/~3× volume, reposts, and unrelated titles/i)).toBeInTheDocument();

    const phrasesInput = screen.getByLabelText('Target search phrases');
    await user.type(phrasesInput, '\ngo engineer');
    expect(
      screen.getByText('3 phrases · up to 420 fetched/run · 35 scored/run'),
    ).toBeInTheDocument();

    const excludedInput = screen.getByLabelText('Excluded title words');
    expect(excludedInput).toHaveValue('Intern');

    await user.click(screen.getByRole('button', { name: '+ Common non-dev' }));
    expect(excludedInput).toHaveValue('Intern\nrecruiter\npayroll\nhr\nsales\ncivil\ngarments');
  });
});
