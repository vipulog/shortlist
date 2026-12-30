import {
  updatePreferencesSchema,
  type FreehireSourceType,
  type PreferencesDto,
  type UpdatePreferencesRequest,
} from '@shortlist/contracts';
import type pg from 'pg';

export type StoredPreferences = Omit<PreferencesDto, 'runLimits' | 'resumeLimits'>;

type PreferencesRow = {
  target_search_phrases: string[];
  country: string;
  excluded_title_words: string[];
  freehire_source_types: FreehireSourceType[];
  freehire_open_within_days: number;
  freehire_countries_only: boolean;
  updated_at: Date;
};

function mapPreferencesRow(row: PreferencesRow): StoredPreferences {
  return {
    targetSearchPhrases: row.target_search_phrases,
    country: row.country,
    excludedTitleWords: row.excluded_title_words,
    freehireSourceTypes: row.freehire_source_types,
    freehireOpenWithinDays: row.freehire_open_within_days,
    freehireCountriesOnly: row.freehire_countries_only,
    updatedAt: row.updated_at.toISOString(),
  };
}

const SELECT_PREFERENCES_SQL = `
  SELECT
    target_search_phrases,
    country,
    excluded_title_words,
    freehire_source_types,
    freehire_open_within_days,
    freehire_countries_only,
    updated_at
  FROM preferences
  WHERE id = 1
`;

export async function getPreferences(pool: pg.Pool): Promise<StoredPreferences> {
  const existing = await pool.query<PreferencesRow>(SELECT_PREFERENCES_SQL);
  const first = existing.rows[0];
  if (first) {
    return mapPreferencesRow(first);
  }

  await pool.query(
    `INSERT INTO preferences (id)
     VALUES (1)
     ON CONFLICT (id) DO NOTHING`,
  );

  const created = await pool.query<PreferencesRow>(SELECT_PREFERENCES_SQL);
  const row = created.rows[0];
  if (!row) {
    throw new Error('Failed to load default preferences row');
  }
  return mapPreferencesRow(row);
}

export async function updatePreferences(
  pool: pg.Pool,
  input: UpdatePreferencesRequest,
): Promise<StoredPreferences> {
  const parsed = updatePreferencesSchema.parse(input);
  const uniqueSourceTypes = Array.from(new Set(parsed.freehireSourceTypes));

  const result = await pool.query<PreferencesRow>(
    `INSERT INTO preferences (
       id,
       target_search_phrases,
       country,
       excluded_title_words,
       freehire_source_types,
       freehire_open_within_days,
       freehire_countries_only,
       updated_at
     )
     VALUES (1, $1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (id) DO UPDATE SET
       target_search_phrases = EXCLUDED.target_search_phrases,
       country = EXCLUDED.country,
       excluded_title_words = EXCLUDED.excluded_title_words,
       freehire_source_types = EXCLUDED.freehire_source_types,
       freehire_open_within_days = EXCLUDED.freehire_open_within_days,
       freehire_countries_only = EXCLUDED.freehire_countries_only,
       updated_at = now()
     RETURNING
       target_search_phrases,
       country,
       excluded_title_words,
       freehire_source_types,
       freehire_open_within_days,
       freehire_countries_only,
       updated_at`,
    [
      parsed.targetSearchPhrases,
      parsed.country,
      parsed.excludedTitleWords,
      uniqueSourceTypes,
      parsed.freehireOpenWithinDays,
      parsed.freehireCountriesOnly,
    ],
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('Failed to persist preferences row');
  }
  return mapPreferencesRow(row);
}
