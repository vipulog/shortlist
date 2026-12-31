# Spec: Search & Discovery Preferences

## Goal

Store the single owner's target search phrases, country, excluded title words, and `freehire` query defaults.

## Requirements

- **Row semantics:** Stored in `preferences(id = 1)`. If missing on `GET`, initialize defaults (`targetSearchPhrases: []`, `country: 'in'`, `excludedTitleWords: []`, `freehireSourceTypes: ['ats', 'company']`, `freehireOpenWithinDays: 14`, `freehireCountriesOnly: false`).
- **Validation:** Validate `PUT` payloads with `updatePreferencesSchema` from `@shortlist/contracts` (plain `z.object`, strips unknown keys; invalid payloads return `400 VALIDATION_ERROR`). Bounds: `targetSearchPhrases` (`<= 50`, trimmed `1..160` chars each), `country` (trimmed `2..10`), `excludedTitleWords` (`<= 100`, trimmed `1..80` chars each), `freehireSourceTypes` (non-empty `1..3` items before deduplication from `ats|company|aggregator`), `freehireOpenWithinDays` (`1..365`), and `freehireCountriesOnly` (boolean). Read-only `updatedAt`, `runLimits` (`maxFetchedPerRun`, `maxJobsScoredPerRun`, `maxPagesPerPhrase`), and `resumeLimits` (`maxResumes`, `maxResumeBytes` capped at `5242880` / 5 MB, `maxResumePages`, `maxResumeChars`) live on `preferencesSchema` (`PreferencesDto`), not `updatePreferencesSchema`.
- **Endpoints (`/api/preferences`, protected by `requireAuth`):**
  - `GET /`: returns `200 PreferencesDto` with server-attached `runLimits` and `resumeLimits`.
  - `PUT /`: upserts `preferences(id = 1)` (deduplicating `freehireSourceTypes` preserving order) and returns `200 PreferencesDto` with server-attached `runLimits` and `resumeLimits`.
- **Module interface:** Expose read/update operations for stored owner preferences (without runtime limit metadata) and an authenticated preferences router that attaches configured `runLimits` and `resumeLimits` to responses.
