# ADR 0007: Single-origin owner deployment

- **Status:** Accepted
- **Date:** `2026-12-31`

## Context

The owner application needs a durable install with private PDF storage, migrations and same-origin cookie authentication. Vite preview is a development tool. The [static demo](0006-static-demo.md) has no owner API.

## Decision

Build the owner client and API together from a locked checkout. Express serves the owner build in production. Ship Docker Compose with one non-root application container and one private PostgreSQL 17 service. Use independent named volumes and run the existing migration CLI before each container start. Keep TLS termination at an optional host proxy. Require explicit production origins consistent with the [session cookie](0003-postgres-session-auth.md).

## Consequences

There is one public origin and no runtime Vite server or mandatory proxy. Operators need build resources and must back up both volumes before upgrading. Startup migration and interrupted-run recovery assume a single app instance. Multiple replicas, subpath hosting and automatic major database upgrades are out of scope.
