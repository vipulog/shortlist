# Running Shortlist

Follow [first installation](../README.md#setup) from a trusted checkout. Run all commands below from `deploy/` on the Docker host. Use a current Docker Engine with Compose v2 supporting `up --wait`. Keep the host private and restrict local accounts and Docker access. Anyone with access to the Docker daemon can read the credentials and uploaded files.

## What runs

- `app` builds the owner UI and API together. A single unprivileged Node process serves both on port 3000. Only host IPv4 loopback publishes this port. The runtime filesystem is read-only except for temporary storage and the `uploads` volume at `/data`. Keep one replica because startup recovers interrupted runs and the worker lives in this process.
- `db` uses PostgreSQL 17 with no published port. On first boot [init.sql](init.sql) creates a non-superuser owner of the `shortlist` database on the `postgres` volume. Compose waits for a successful TCP query as that role. The app runs pending SQL migrations before listening. A failed migration prevents startup.
- The project name defaults to `shortlist`. Keep it stable to reuse the same volumes. The stack is independent of the development database and repository-root configuration. Both services restart unless stopped. Use `docker compose down` to stop and remove containers while keeping data. **Never add `-v` to a real installation.**

## Configure

Run `sh init.sh` once. It refuses to overwrite either private file and creates both with mode 0600. Keep them out of version control. Avoid sharing full Compose configuration or container inspection output, which can contain secrets.

**`.env`** holds two independent randomly generated passwords and `SHORTLIST_PORT` (3000). `SHORTLIST_ADMIN_PASSWORD` is for database administration. Only the database container receives it. `SHORTLIST_DB_PASSWORD` authenticates the application. Database initialization runs only on an empty volume. Changing a password here alone will break access. For rotation, stop the app, use `docker compose exec db psql -U postgres` and its `\password shortlist` or `\password postgres` prompt, then update the matching value with the same new 64-character random hex password and recreate both services. Shell variables override Compose substitutions.

**`.env.app`** starts as a copy of [the application template](.env.example). Uncomment overrides as needed. Single-quote literal values containing `$` or `#`. Leave the image's internal host, port, paths and production mode unchanged. After edits run `docker compose up -d --wait` to apply changes.

| Setting                                                           | Default and guidance                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `APP_ORIGINS`, `COOKIE_SECURE`                                    | Local HTTP on `127.0.0.1` and `localhost` at port 3000, Secure off. If changing `SHORTLIST_PORT`, match the browser port here. Use exact origins without paths, trailing slashes or default ports.                                                                             |
| `OWNER_TZ`                                                        | UTC. Use your IANA timezone, e.g. `Europe/Berlin`, for dates and follow-ups.                                                                                                                                                                                                   |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`                        | Blank. Set all three for an OpenAI-compatible Chat Completions endpoint with structured outputs. Use a trusted HTTPS base URL including the API prefix. Loopback inside the container refers to the app itself. Without scoring you can still upload, discover and track jobs. |
| `FREEHIRE_BASE_URL`, `FREEHIRE_HEALTH_URL`, `FREEHIRE_USER_AGENT` | Defaults target freehire.me and identify the client as `shortlist/0.1`. For another compatible service set both API and health URLs.                                                                                                                                           |
| `MAX_RESUMES`, `MAX_RESUME_BYTES`, `MAX_RESUME_PAGES`             | 5 files (1–20), 5242880 bytes per file (1–5242880), 10 pages (positive integer). Lower these to limit storage and PDF processing.                                                                                                                                              |
| `MAX_RESUME_CHARS`, `MAX_JD_CHARS_FOR_LLM`                        | 6000 per scrubbed resume (200–50000), 20000 per job description (500–200000). Budget for all resumes plus instructions and output in the model context.                                                                                                                        |
| `MAX_JOBS_SCORED_PER_RUN`, `LLM_CONCURRENCY`                      | 50 jobs (1–500), 3 simultaneous requests (1–10). Reduce to manage spend and rate limits.                                                                                                                                                                                       |
| `MAX_PAGES_PER_PHRASE`, `MAX_FETCHED_PER_RUN`                     | 3 pages per phrase (1–10), 500 fetched jobs per run (1–5000). Limit discovery traffic separately from scoring.                                                                                                                                                                 |

Discovery sends search criteria to Freehire. Scoring sends job descriptions and contact-redacted resume text to your configured model provider. Redaction can leave identifying details. The database holds the full extracted text, sessions and personal notes. Protect backups accordingly.

## HTTPS after private setup

Complete setup locally or over the SSH tunnel first. Verify `setupComplete` is true at `/api/auth/status`. Keep the loopback binding. Use a dedicated hostname at the domain root. Set both values in `.env.app` and run `docker compose up -d --wait` before enabling the proxy.

```dotenv
APP_ORIGINS=https://jobs.example.org
COOKIE_SECURE=true
```

Example Caddy configuration for a proxy running on the host with DNS and certificate issuance configured for your hostname:

```caddyfile
jobs.example.org {
    reverse_proxy 127.0.0.1:3000 {
        header_up -Forwarded
        header_up -X-Forwarded-For
    }
}
```

Preserve Origin and cookies, disable API caching and allow multipart uploads above 5 MiB including overhead. Allow time for model retries. Express does not trust forwarded identity. Requests from the same proxy share the setup/login limit of 10 attempts per 15 minutes. Sign in again on the HTTPS hostname. Keep proxy access restricted to the owner where possible.

## Paired backup and upgrades

Wait for active runs to finish. Stop the app to prevent writes between snapshots. Run this in a shell with a private home directory and keep an encrypted off-host copy of the result and configuration. Record the deployed Git revision with each backup.

```sh
(
  set -eu
  umask 077
  backup=$(mktemp -d "$HOME/shortlist-backup.XXXXXXXX")
  echo "$backup"
  docker compose stop app
  docker compose exec -T db pg_dump -U shortlist -Fc shortlist > "$backup/db.dump"
  docker compose run --rm -T --no-deps app tar -C /data -cf - resumes > "$backup/resumes.tar"
  docker compose exec -T db pg_restore --list < "$backup/db.dump" > /dev/null
  tar -tf "$backup/resumes.tar" > /dev/null
)
```

Check for errors before continuing. The app stays stopped. Resume with `docker compose up -d --wait` for a backup only. For upgrades, check out the desired revision, review template changes, then run `docker compose pull db` and `docker compose build --pull app` followed by `docker compose up --wait`. Stay on PostgreSQL 17 until a planned major-version migration. For rollback restore both archives at the previous revision.

## Restore to a fresh installation

Use an empty project on a private host at the backed-up revision. Run `sh init.sh` to generate fresh credentials, restore your app settings and set `backup` to the trusted backup directory. Leave the proxy disabled. Run each command only after the previous one succeeds.

```sh
docker compose build app
docker compose up --wait db
docker compose exec -T db pg_restore --exit-on-error --no-owner -U shortlist -d shortlist < "$backup/db.dump"
docker compose run --rm -T --no-deps app tar -C /data -xf - < "$backup/resumes.tar"
docker compose exec -T db psql -U shortlist -d shortlist -c 'DELETE FROM sessions'
docker compose up --wait
```

Sign in with the original account, check tracked jobs and download a known PDF before retiring the old installation. If prompted for new owner setup, stop and check the project, volumes and restore.

## Diagnose startup

Use `docker compose ps` and inspect `docker compose logs --tail 100 app db` privately. A failed database probe can indicate credentials no longer match the initialized volume. For app failures check migrations, origin/cookie validation and storage permissions. `/api/healthz` checks liveness. `/api/readyz` checks database connectivity and a write probe in `/data`. An unhealthy probe alone does not restart a running process.
