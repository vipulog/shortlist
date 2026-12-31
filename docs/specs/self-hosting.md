# Self-hosted owner workspace

- One production server serves the built owner HTML for HTML GET/HEAD navigations, including deep links. Revalidate HTML on every load. Serve hashed assets from the owner build with immutable caching. Missing assets, API misses and non-navigation requests keep the JSON 404. API responses are private and must never be cached.
- Production requires explicit canonical browser origins. Local HTTP is loopback only with insecure cookies. HTTPS requires Secure cookies. Keep setup private until the first owner exists. Preserve the browser Origin through the proxy. Ignore forwarded client identity.
- The supported Compose installation builds from the checkout. Only the app publishes a loopback port. PostgreSQL 17 initializes a dedicated non-superuser database owner on an empty volume. The app runs migrations before listening, aborting on failure. Readiness requires database access and writable storage.
- One replica owns the run sweep and worker lifecycle. Keep uploaded resumes and staging on one writable volume outside the static tree. Preserve both database and files across upgrades. Stop the app before paired backup and restore.
- No external credentials are required to boot. Provider settings, timezone, upload and run limits remain environment-driven. Development servers and the static demo stay separate.

## Nix

- `packages.<system>.shortlist` and `default` expose the production server and migration CLI. The package contains the owner build and SQL migrations. Its install check loads the installed API and exercises native Argon2.
- `nixosModules.shortlist` and `default` expose the opt-in `services.shortlist` module. A disabled module creates no service or database. Enabling it binds IPv4 loopback, derives allowed origins and Secure cookies from the port and optional HTTPS origin, and keeps PDFs under `/var/lib/shortlist`.
- Local mode provisions a role and database named `shortlist` and connects through the PostgreSQL socket using the configured port. External mode requires a runtime environment file with `DATABASE_URL` and leaves the host database configuration alone. A migration failure blocks the server from starting.
- The x86-64 Linux VM check covers private setup, a resume upload, session persistence and authenticated retrieval after service restart. See the [Nix guide](../nix.md).
