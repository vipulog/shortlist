# Spec: Search & Discovery Preferences

## Goal

Store the single owner's target search phrases, country, excluded title words, and `freehire` query defaults.

## Requirements

- **Row semantics:** Stored in `preferences(id = 1)`. If missing on `GET`, initialize defaults matching `0001_init.sql` (`targetSearchPhrases: []`, `country: 'in'`, `excludedTitleWords: []`, `freehireSourceTypes: ['ats', 'company']`, `freehireOpenWithinDays: 14`, `freehireCountriesOnly: false`).
- **Validation:** Validate `PUT` payloads strictly against `updatePreferencesSchema` from `@shortlist/contracts` (`targetSearchPhrases <= 50`, `excludedTitleWords <= 100`, `freehireSourceTypes` non-empty subset of `ats|company|aggregator`, `freehireOpenWithinDays` `1..365`, `country` `2..10`).
- **Endpoints (`/api/preferences`):**
  - `GET /`: returns `200 PreferencesDto`.
  - `PUT /`: upserts `preferences(id = 1)` (deduplicating `freehireSourceTypes` preserving order) and returns `200 PreferencesDto`.
- **Module exports:** Export `getPreferences(pool)`, `updatePreferences(pool, input)`, and `createPreferencesRouter(pool)`.
