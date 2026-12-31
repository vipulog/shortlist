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

## Updating the package

The [flake](../flake.nix) uses flake-parts and import-tree to load the files under `flake-parts/`. The lock pins nixpkgs, including Node 22 and the pnpm 12 build tool. The frozen workspace lock determines app dependencies. The Nix build installs the production dependency graph offline and checks the installed API, migrations, web build and native Argon2 binding.

After a dependency change, set `pnpmDeps.hash` in [packages.nix](../flake-parts/packages.nix) to an empty string, build, copy the reported `got` hash into the expression and build again. New source files must be tracked by Git. Evaluate all targets with `nix flake check --all-systems --no-build`.
