# ADR 0006: Static demo with per-tab data

- **Status:** Accepted
- **Date:** `2026-12-31`

## Context

Prospective users need a way to explore Shortlist before installing PostgreSQL or configuring a model. The [single-owner model](0003-postgres-session-auth.md) has no visitor isolation. A shared demo account would expose edits across sessions and require managing uploads, provider access and cleanup.

## Decision

Build a separate static artifact with Vite's demo mode. Reuse workspace components, TanStack Query and contract schemas. Select the router and request implementation at build time. The demo uses hash routing and an in-memory workspace initialized from fictional data. It has no API proxy, auth routes, server changes or runtime switch in the owner app. Publish only the demo artifact on a separate hostname.

## Consequences

Refresh discards edits. Examples illustrate the workflow and cannot establish live model quality. The local implementation mirrors the visible subset of SQL-backed filtering and application transitions. When those rules change, update the [demo](../specs/demo-mode.md) and its parity tests alongside them.
