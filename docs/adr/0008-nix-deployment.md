# ADR 0008: Native Nix deployment

- **Status:** Accepted
- **Date:** `2026-12-31`

## Context

NixOS hosts can manage the [single-origin deployment](0007-self-hosting.md) directly through systemd and the system PostgreSQL module. They need a reproducible application closure and a way to provision secrets without including them in the Nix store.

## Decision

Use flake-parts with a locked nixpkgs input. Package the existing owner build and migration CLI together. Fetch pnpm dependencies as a fixed-output derivation, build offline and install only the API dependency graph and compiled artifacts. Keep migrations explicit for standalone users.

The NixOS module runs migrations before every service start. By default it provisions the matching system user, database and PostgreSQL role for local peer authentication. Respect the host's PostgreSQL version. Support external databases and provider credentials through a systemd environment file supplied at runtime. Keep HTTPS termination outside the service.

## Consequences

No container runtime or database password is required for the local configuration. Administrators manage system PostgreSQL upgrades and paired backups. Reverting a Nix generation cannot undo database migrations or restore uploaded files. The same single-instance and private setup constraints apply to both deployment methods.
