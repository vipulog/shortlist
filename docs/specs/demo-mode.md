# Interactive demo

## Scope

The separate static web build lets visitors try Shortlist without creating an owner or running the API. The owner build retains its existing [authentication](auth.md) and browser routes. See [ADR 0006](../adr/0006-static-demo.md).

## Behavior

- Open the demo at Matches. Hash routes support direct links and reloads on static hosts, including subdirectories. All six workspace views share the owner UI. Login and setup are absent.
- Identify fictional data and illustrative scores, explain that refreshing discards edits, and offer Reset demo and a link to the self-hosting instructions. Reset reloads the current view. Every tab starts independently. No app data is persisted.
- Seed three resume variants, search preferences, jobs across all four views including a manual entry in Matches, and terminal discovery runs. Include contrasting resume recommendations, verifiable warning signs, a weak match without a recommendation, and follow-ups relative to today in the demo owner's timezone.
- Support [job filters, sorting, paging and details](jobs.md). When all matches have been reviewed, suggest resetting the demo. Support [application edits](applications.md), including resume choice, notes, dates, status transitions, archive and restore. Recompute history and summary from those edits. Marking a job applied only updates tracking.
- Show read-only run history, search preferences, and fictional redacted and extracted resume previews. No account controls, uploads, downloads, preference changes, live search, retry, manual intake, external posting links, or re-scoring.

## Data boundary

Use the existing browser-safe contracts. Handle only GET for the fictional profile, job list and detail, summary, resumes, preferences and runs, and PATCH for applications. Validate filters and patches. Reject missing records, invalid inputs and unsupported operations locally. Never fall back to HTTP. Never include real resumes, postings, credentials or owner records in the fixtures.

The built demo needs only static assets. Verify with the standalone Playwright suite without a database or API. Check isolation across tabs, refresh and reset, and fail on unexpected network activity.

## Publishing

The [CI workflow](../../.github/workflows/ci.yml) packages the static directory produced by `pnpm test:e2e:demo` on pushes and manual runs on `main`. Only the deployment job can publish to GitHub Pages. It depends on hygiene, verification, E2E, Compose smoke test and Nix check success, queues deployments one at a time and checks that the revision is still current before publishing. Keeping multiple pending jobs prevents a slow older build from displacing a newer queued deployment. Pull requests never deploy. See [Pages setup and redeployment](../../README.md#publish-the-demo-on-github-pages).
