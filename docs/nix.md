# Shortlist with Nix

The flake exports `packages.<system>.shortlist` and the same package as `default` for x86-64 Linux, ARM64 Linux and Apple Silicon. Enable `nix-command` and `flakes` in Nix. Run the examples from a checkout of the desired revision.

## Standalone package

Use this mode with an existing PostgreSQL 17 database. Supply `DATABASE_URL` through the process environment using your secret manager. The database role must be able to apply migrations. The binaries do not load the development environment file.

```sh
nix build .#shortlist
export DATA_DIR="$HOME/.local/share/shortlist"
export APP_ORIGINS=http://127.0.0.1:3000,http://localhost:3000
export OWNER_TZ=UTC
./result/bin/shortlist-migrate && ./result/bin/shortlist
```

The server runs in production mode. Without an explicit `DATA_DIR`, the wrapper uses `data` under the current directory. Use an absolute persistent path. Open [private setup](http://127.0.0.1:3000/setup) before exposing a proxy. Always stop the old instance and back up the database and PDFs together before migrating. Run only one instance.

## NixOS service

Add the input to your system flake and import the module into the host configuration. Keep your existing nixpkgs input and host modules. Pin the desired revision in your system lock file. The module defaults to Shortlist's own locked package.

```nix
{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  inputs.shortlist.url = "github:vipulog/shortlist";

  outputs = {nixpkgs, shortlist, ...}: {
    nixosConfigurations.myhost = nixpkgs.lib.nixosSystem {
      modules = [
        ./configuration.nix
        shortlist.nixosModules.shortlist
        ({pkgs, ...}: {
          services.shortlist.enable = true;
          # For a new PostgreSQL installation only.
          services.postgresql.package = pkgs.postgresql_17;
        })
      ];
    };
  };
}
```

Use a current NixOS release with `postgresql.target`. Keep the existing PostgreSQL major version on a configured host. The example uses PostgreSQL 17 for a fresh database. Check that the name `shortlist` is available before enabling the service. Local mode provisions a system user and a same-named role with ownership of the `shortlist` database. It uses peer authentication on `/run/postgresql` and respects the host's PostgreSQL port.

Apply your system configuration, then check startup.

```sh
sudo nixos-rebuild switch --flake .#myhost
systemctl status shortlist.service
curl -fsS http://127.0.0.1:3000/api/readyz
```

Complete [owner setup](http://127.0.0.1:3000/setup) privately. On a remote host use `ssh -N -L 3000:127.0.0.1:3000 user@server` first. No ports are opened in the firewall. The first successful setup permanently claims the workspace. After setup, use `publicOrigin` and a host proxy for [HTTPS](../deploy/README.md#https-after-private-setup). The module sets the origin and cookie flags for you.

### Options

Set the following under `services.shortlist`. The module is also exported as `nixosModules.default`.

| Option                   | Default                    | Behavior                                                                                                                                                           |
| ------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `enable`                 | `false`                    | Run one owner instance with automatic migrations before every start.                                                                                               |
| `package`                | Flake package for the host | Override with a package providing both executables.                                                                                                                |
| `port`                   | `3000`                     | Listen on 127.0.0.1, range 1024–65535. Local browser origins include localhost and 127.0.0.1 at this port.                                                         |
| `publicOrigin`           | `null`                     | Set an exact HTTPS origin such as `https://jobs.example.org` to allow only that browser origin and enable Secure cookies. Omit default ports and trailing slashes. |
| `ownerTimeZone`          | `"UTC"`                    | IANA time zone for dates and follow-ups.                                                                                                                           |
| `database.createLocally` | `true`                     | Manage the local role and database. Set to `false` to supply an existing database instead.                                                                         |
| `environmentFile`        | `null`                     | Absolute string path to a runtime systemd environment file outside the Nix store. Required for external databases.                                                 |

### External database and optional scoring

```nix
services.shortlist = {
  enable = true;
  database.createLocally = false;
  environmentFile = "/run/secrets/shortlist";
  ownerTimeZone = "Europe/Berlin";
};
```

Provision the file before service startup using your secrets manager. Use a root-owned file with mode 0600. Pass its path as a quoted string. Never embed credentials in a Nix expression, source tree or store path.

Use systemd `KEY=value` lines. For an external database include `DATABASE_URL` for a role with permission to migrate. With either database mode, supply all three of `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` to enable scoring. Other [provider and limit settings](../deploy/README.md#configure) work here too. The file takes precedence over module settings, so leave service-managed values such as `HOST`, `DATA_DIR` and `APP_ORIGINS` out. Restart the service after changing the file.

### Upgrades and recovery

Keep one instance. Wait for active runs to finish and stop it with `sudo systemctl stop shortlist`. For the default local configuration, run these commands from a private backup directory before changing revisions.

```sh
umask 077
sudo -u shortlist pg_dump -h /run/postgresql -Fc shortlist > shortlist.dump
sudo tar -C /var/lib/shortlist -cf - resumes > resumes.tar
pg_restore --list shortlist.dump > /dev/null
tar -tf resumes.tar > /dev/null
```

Use `-p` for a custom database port. Back up external databases with the corresponding provider tools. Keep the archives together, encrypted and off-host. Update your flake lock and rebuild. Start the service if it remains stopped. The service waits for local database setup. A failed migration prevents the server from starting. Inspect `journalctl -u shortlist` privately for errors.

A generation rollback alone cannot restore data. Restore both archives at the matching revision with the service stopped. For a fresh local database owned by `shortlist`, use `sudo -u shortlist pg_restore -h /run/postgresql --exit-on-error --no-owner -d shortlist < shortlist.dump` before the first migration. Restore the matching files into an empty state directory before starting the service.

```sh
sudo install -d -o shortlist -g shortlist -m 0700 /var/lib/shortlist
sudo -u shortlist tar -C /var/lib/shortlist -xf - < resumes.tar
sudo -u shortlist psql -h /run/postgresql -d shortlist -c 'DELETE FROM sessions'
sudo systemctl start shortlist
```

Sign in with the original account and verify a known PDF download. If prompted for new owner setup, stop and check the database and restore.

## Updating the package

The [flake](../flake.nix) uses flake-parts and import-tree to load the files under `flake-parts/`. The lock pins nixpkgs, including Node 22 and the pnpm 12 build tool. The frozen workspace lock determines app dependencies. The Nix build installs the production dependency graph offline and checks the installed API, migrations, web build and native Argon2 binding.

After a dependency change, set `pnpmDeps.hash` in [packages.nix](../flake-parts/packages.nix) to an empty string, build, copy the reported `got` hash into the expression and build again. New source files must be tracked by Git. Evaluate all targets with `nix flake check --all-systems --no-build`.

On x86-64 Linux with KVM, run `nix flake check -L` to build the package and exercise the NixOS module in a VM. The check also evaluates disabled and external-database configurations. The VM runs PostgreSQL 17 on a custom port and verifies setup, PDF access control and persistence across a service restart.
