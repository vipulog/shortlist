# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Lucide icons; Node.js, Express, and PostgreSQL backend.

## Users

A single self-hosted owner running an active daily job search: discovering relevant job postings, pasting job descriptions found independently, comparing each job against multiple uploaded PDF resumes to pick the best match, checking for warning signs (pay gaps, bonds, night/rotating shifts, location mismatches, vague scope), and tracking every application from match through screening, interview, offer, or archive without losing follow-up dates or re-applying to dismissed roles.

## Product Purpose

Shortlist replaces fragmented spreadsheets, static HTML trackers, and scattered browser tabs with one calm, fast, session-friendly workspace. Success means the owner can run daily search and application-tracking sessions end to end in one place with full visibility into why a resume was recommended, what risks a posting carries, and what needs follow-up next.

## Positioning

- **Single-owner, self-hosted:** Zero telemetry, zero public signup, and API keys configured outside the UI.
- **Multi-resume transparency:** Compares postings against uploaded PDF resumes (default limit 5, configurable via `MAX_RESUMES`), previews the contact-info-redacted text sent to the LLM (closing XML tags escaped when embedded in the prompt), and recommends one resume per job (or none) with plain-text reasoning, minimum years required, and warning signs.
- **Unified pipeline:** One underlying status pipeline backing four views (Matches, Saved, Pipeline, Archive) plus a slim Matches summary strip (overdue follow-ups, active interviews, unreviewed matches, last run status); plus two utility views (Runs for discovery/retry history and Settings for resumes, preferences, scoring status, and sign-out).

## Operating Context

- Desktop-first, responsive web workspace built for long daily job-search sessions with visible focus states and modal/drawer accessibility (focus trapping, restoration, background `inert`, and `Escape` dismissal) — neither a cluttered spreadsheet nor a marketing landing page.
- Daily workflow: reviewing discovery runs alongside manually pasted job descriptions, comparing each role against uploaded PDF resumes, checking for warning signs, and triaging roles through Saved, Pipeline, and Archive with follow-up dates.
- Self-hosted setup: one-time owner account creation and direct configuration in Settings rather than a guided onboarding wizard.

## Interactive preview

The [static demo](docs/specs/demo-mode.md) lets prospective self-hosters explore a fictional workspace before setup. Changes stay in the current tab until refresh. Sample scores illustrate how to inspect a recommendation and its warning signs. Discovery, scoring and PDF processing require a self-hosted installation.

## Capabilities and Constraints

- **Untrusted content & link safety:** Job descriptions and LLM outputs must render as plain text (never untrusted Markdown or raw HTML), and outbound links must be restricted to safe web URLs.
- **Application notes:** One mutable scratchpad per application rather than an append-only note feed.

## Brand Commitments

- Product name: `Shortlist`

## Product Principles

1. **Single-owner privacy and local control:** Keep all data self-hosted with zero telemetry and no public signup.
2. **Transparent LLM evaluation:** Show what text is sent, why a resume was chosen, and which warning signs were found.
3. **No silent drops or hidden thresholds:** Store every fetched non-excluded posting, surface explicit run caps, counts, and errors honestly (fetch/scoring caps and deferred backlog), and suppress dismissed roles on repeat runs.
4. **Calm session durability:** Support long daily workflows with one unified status pipeline, visible focus states and accessible drawers/modals (focus trap/restore, background `inert`, and `Escape` dismissal), and clear follow-up visibility.
5. **Safe untrusted-content boundaries:** Treat external job descriptions and LLM outputs as untrusted plain text.
