import {
  FREEHIRE_SOURCE_TYPES,
  type FreehireSourceType,
  type PreferencesDto,
  updatePreferencesSchema,
} from '@shortlist/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ApiClientError, apiRequest } from '../../app/api-client.js';

const FREEHIRE_MAX_PAGE_SIZE = 100;

const COMMON_NON_DEV_EXCLUSIONS = [
  'recruiter',
  'payroll',
  'hr',
  'sales',
  'civil',
  'garments',
  'intern',
] as const;

const ROLE_SUFFIX_WORDS = new Set([
  'developer',
  'engineer',
  'eng',
  'dev',
  'senior',
  'junior',
  'lead',
  'staff',
  'principal',
  'mid',
  'associate',
  'the',
  'and',
  'for',
  'of',
  'in',
]);

const SOURCE_TYPE_LABELS: Record<FreehireSourceType, { title: string; hint: string }> = {
  ats: { title: 'ATS boards', hint: 'Greenhouse, Lever, Ashby, and similar systems.' },
  company: { title: 'Company pages', hint: 'Direct employer career sites.' },
  aggregator: {
    title: 'Aggregators',
    hint: 'Job boards like LinkedIn — expect ~3× volume, reposts, and unrelated titles.',
  },
};

function findPhraseOverlapHint(phrases: readonly string[]): string | null {
  const seenBaseSignatures = new Map<string, string>();
  let hasBroadQa = false;

  for (const phrase of phrases) {
    const trimmed = phrase.trim();
    if (!trimmed) {
      continue;
    }
    const tokens = trimmed
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 0);
    if (tokens.length === 1 && tokens[0] === 'qa') {
      hasBroadQa = true;
    }
    const baseTokens = Array.from(new Set(tokens.filter((token) => !ROLE_SUFFIX_WORDS.has(token))));
    if (baseTokens.length === 0) {
      continue;
    }
    baseTokens.sort();
    const signature = baseTokens.join(' ');
    const prior = seenBaseSignatures.get(signature);
    if (prior && prior.toLowerCase() !== trimmed.toLowerCase()) {
      return `Overlap hint: "${prior}" and "${trimmed}" share the same base words and divide your per-run fetch budget.`;
    }
    seenBaseSignatures.set(signature, trimmed);
  }

  if (hasBroadQa) {
    return 'Tip: broad single-word "QA" can match unrelated titles; consider a tighter phrase like "QA engineer".';
  }
  return null;
}

function appendUniqueWords(raw: string, wordsToAdd: readonly string[]): string {
  const existing = parseLines(raw);
  const seen = new Set(existing.map((word) => word.toLowerCase()));
  const next = [...existing];
  for (const word of wordsToAdd) {
    if (!seen.has(word.toLowerCase())) {
      seen.add(word.toLowerCase());
      next.push(word);
    }
  }
  return next.join('\n');
}

function parseLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function collectZodFieldErrors(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): Record<string, string[]> {
  const output: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : '_root';
    const existing = output[key];
    if (existing) {
      existing.push(issue.message);
    } else {
      output[key] = [issue.message];
    }
  }
  return output;
}

type PreferencesFormProps = {
  initial: PreferencesDto;
  initialSavedNotice: boolean;
  onSaved: (updated: PreferencesDto) => void;
};

function PreferencesForm({ initial, initialSavedNotice, onSaved }: PreferencesFormProps) {
  const [phrasesText, setPhrasesText] = useState(() => initial.targetSearchPhrases.join('\n'));
  const [excludedText, setExcludedText] = useState(() => initial.excludedTitleWords.join('\n'));
  const [country, setCountry] = useState(initial.country);
  const [sourceTypes, setSourceTypes] = useState<FreehireSourceType[]>(initial.freehireSourceTypes);
  const [openWithinDays, setOpenWithinDays] = useState(() =>
    String(initial.freehireOpenWithinDays),
  );
  const [countriesOnly, setCountriesOnly] = useState(initial.freehireCountriesOnly);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(initialSavedNotice);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const parsedPhrases = parseLines(phrasesText);
  const phraseCount = parsedPhrases.length;
  const maxFetchPotential = Math.min(
    phraseCount * initial.runLimits.maxPagesPerPhrase * FREEHIRE_MAX_PAGE_SIZE,
    initial.runLimits.maxFetchedPerRun,
  );
  const overlapHint = findPhraseOverlapHint(parsedPhrases);

  function toggleSourceType(sourceType: FreehireSourceType) {
    setSavedNotice(false);
    setSourceTypes((prev) =>
      prev.includes(sourceType)
        ? prev.filter((item) => item !== sourceType)
        : [...prev, sourceType],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});
    setSavedNotice(false);

    const parsedDays = Number.parseInt(openWithinDays, 10);
    const candidate = {
      targetSearchPhrases: parseLines(phrasesText),
      country: country.trim(),
      excludedTitleWords: parseLines(excludedText),
      freehireSourceTypes: sourceTypes,
      freehireOpenWithinDays: Number.isNaN(parsedDays) ? -1 : parsedDays,
      freehireCountriesOnly: countriesOnly,
    };

    const validated = updatePreferencesSchema.safeParse(candidate);
    if (!validated.success) {
      setFieldErrors(collectZodFieldErrors(validated.error.issues));
      setErrorMessage('Fix the highlighted fields before saving.');
      return;
    }

    setSaving(true);
    try {
      const updated = await apiRequest<PreferencesDto>('/api/preferences', {
        method: 'PUT',
        body: validated.data,
      });
      setSavedNotice(true);
      onSaved(updated);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
        if (error.fieldErrors) {
          setFieldErrors(error.fieldErrors);
        }
      } else {
        setErrorMessage('Could not save preferences.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-md border border-danger bg-danger-tint px-3 py-2 text-dense text-danger whitespace-pre-wrap"
        >
          {errorMessage}
        </div>
      ) : null}

      <div>
        <label htmlFor="pref-phrases" className="block text-label font-medium text-ink">
          Target search phrases
        </label>
        <textarea
          id="pref-phrases"
          rows={4}
          value={phrasesText}
          onChange={(event) => {
            setSavedNotice(false);
            setPhrasesText(event.target.value);
          }}
          placeholder={'software engineer backend\ngo developer'}
          className="mt-1 block w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <p className="mt-1 text-label text-ink-muted">
          One phrase per line (up to 50). Matches job titles ranked by relevance; prefer concise
          terms over duplicate Developer/Engineer pairs.
        </p>
        <p className="mt-1 text-label text-ink-secondary tabular-nums">
          {phraseCount} {phraseCount === 1 ? 'phrase' : 'phrases'} · up to{' '}
          {maxFetchPotential.toLocaleString()} fetched/run ·{' '}
          {initial.runLimits.maxJobsScoredPerRun.toLocaleString()} scored/run
        </p>
        {overlapHint ? <p className="mt-1 text-label text-warning">{overlapHint}</p> : null}
        {fieldErrors['targetSearchPhrases']?.[0] ? (
          <p className="mt-1 text-label text-danger">{fieldErrors['targetSearchPhrases'][0]}</p>
        ) : null}
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="pref-excluded" className="block text-label font-medium text-ink">
            Excluded title words
          </label>
          <button
            type="button"
            onClick={() => {
              setSavedNotice(false);
              setExcludedText((prev) => appendUniqueWords(prev, COMMON_NON_DEV_EXCLUSIONS));
            }}
            className="inline-flex h-6 items-center rounded-sm border border-border-strong bg-surface px-2 text-label font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            + Common non-dev
          </button>
        </div>
        <textarea
          id="pref-excluded"
          rows={3}
          value={excludedText}
          onChange={(event) => {
            setSavedNotice(false);
            setExcludedText(event.target.value);
          }}
          placeholder={'intern\nprincipal'}
          className="mt-1 block w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <p className="mt-1 text-label text-ink-muted">
          One entry per line (up to 100). Matched as whole words on discovered titles.
        </p>
        {fieldErrors['excludedTitleWords']?.[0] ? (
          <p className="mt-1 text-label text-danger">{fieldErrors['excludedTitleWords'][0]}</p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="pref-country" className="block text-label font-medium text-ink">
            Country code
          </label>
          <input
            id="pref-country"
            type="text"
            maxLength={10}
            value={country}
            onChange={(event) => {
              setSavedNotice(false);
              setCountry(event.target.value);
            }}
            className="mt-1 block h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <p className="mt-1 text-label text-ink-muted">ISO country code, e.g. in, us, gb.</p>
          {fieldErrors['country']?.[0] ? (
            <p className="mt-1 text-label text-danger">{fieldErrors['country'][0]}</p>
          ) : null}
        </div>

        <div>
          <label htmlFor="pref-open-days" className="block text-label font-medium text-ink">
            Posted within (days)
          </label>
          <input
            id="pref-open-days"
            type="number"
            min={1}
            max={365}
            value={openWithinDays}
            onChange={(event) => {
              setSavedNotice(false);
              setOpenWithinDays(event.target.value);
            }}
            className="mt-1 block h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-body text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <p className="mt-1 text-label text-ink-muted">Between 1 and 365 days.</p>
          {fieldErrors['freehireOpenWithinDays']?.[0] ? (
            <p className="mt-1 text-label text-danger">
              {fieldErrors['freehireOpenWithinDays'][0]}
            </p>
          ) : null}
        </div>
      </div>

      <fieldset>
        <legend className="text-label font-medium text-ink">Discovery source types</legend>
        <div className="mt-2 space-y-2 rounded-md border border-border bg-surface-subtle p-3">
          {FREEHIRE_SOURCE_TYPES.map((sourceType) => {
            const checked = sourceTypes.includes(sourceType);
            const info = SOURCE_TYPE_LABELS[sourceType];
            return (
              <label
                key={sourceType}
                className="flex cursor-pointer items-start gap-2.5 text-dense text-ink"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleSourceType(sourceType)}
                  className="mt-0.5 h-4 w-4 rounded border-border-strong accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <span>
                  <span className="font-medium">{info.title}</span>
                  <span className="block text-label text-ink-secondary">{info.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
        {fieldErrors['freehireSourceTypes']?.[0] ? (
          <p className="mt-1 text-label text-danger">{fieldErrors['freehireSourceTypes'][0]}</p>
        ) : null}
      </fieldset>

      <label className="flex cursor-pointer items-start gap-2.5 text-dense text-ink">
        <input
          type="checkbox"
          checked={countriesOnly}
          onChange={(event) => {
            setSavedNotice(false);
            setCountriesOnly(event.target.checked);
          }}
          className="mt-0.5 h-4 w-4 rounded border-border-strong accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
        <span>
          <span className="font-medium">Restrict strictly to selected country</span>
          <span className="block text-label text-ink-secondary">
            Sends countries_only=true to freehire instead of broader country matching.
          </span>
        </span>
      </label>

      <div className="flex items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-accent px-3.5 py-2 text-dense font-medium text-surface transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save preferences'}
        </button>
        {savedNotice ? (
          <span
            role="status"
            className="rounded-sm bg-positive-tint px-2 py-0.5 text-label font-medium text-positive"
          >
            Saved
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function PreferencesSection() {
  const queryClient = useQueryClient();
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const preferencesQuery = useQuery({
    queryKey: ['preferences'],
    queryFn: () => apiRequest<PreferencesDto>('/api/preferences'),
  });

  return (
    <section
      aria-labelledby="preferences-heading"
      className="rounded-lg border border-border bg-surface p-6"
    >
      <div>
        <h2 id="preferences-heading" className="text-section-title font-semibold text-ink">
          Search Preferences
        </h2>
        <p className="mt-1 text-dense text-ink-secondary">
          Configure discovery phrases, whole-word title exclusions, and default freehire query
          filters.
        </p>
      </div>

      {preferencesQuery.isLoading ? (
        <div className="mt-5 space-y-3" aria-label="Loading preferences">
          <div className="h-20 animate-pulse rounded-md bg-surface-subtle" />
          <div className="h-10 animate-pulse rounded-md bg-surface-subtle" />
        </div>
      ) : preferencesQuery.isError || !preferencesQuery.data ? (
        <div
          role="alert"
          className="mt-5 rounded-md border border-danger bg-danger-tint px-3 py-3 text-dense text-danger"
        >
          <p className="whitespace-pre-wrap">Could not load search preferences.</p>
          <button
            type="button"
            onClick={() => void preferencesQuery.refetch()}
            className="mt-2 rounded-md border border-danger bg-surface px-2.5 py-1 text-label font-medium text-danger hover:bg-danger-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Retry
          </button>
        </div>
      ) : (
        <PreferencesForm
          key={preferencesQuery.data.updatedAt}
          initial={preferencesQuery.data}
          initialSavedNotice={lastSavedAt === preferencesQuery.data.updatedAt}
          onSaved={(updated) => {
            setLastSavedAt(updated.updatedAt);
            queryClient.setQueryData(['preferences'], updated);
          }}
        />
      )}
    </section>
  );
}
