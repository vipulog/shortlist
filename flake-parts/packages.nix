{
  perSystem = {
    pkgs,
    lib,
    ...
  }: let
    pnpm = pkgs.pnpm_12;
    nodejs = pkgs.nodejs_22;
    manifests = [
      ../package.json
      ../pnpm-lock.yaml
      ../pnpm-workspace.yaml
      ../apps/api/package.json
      ../apps/web/package.json
      ../packages/contracts/package.json
    ];
    source = files:
      lib.fileset.toSource {
        root = ../.;
        fileset = lib.fileset.unions (manifests ++ files);
      };
  in {
    packages = rec {
      default = shortlist;

      shortlist = pkgs.stdenvNoCC.mkDerivation {
        pname = "shortlist";
        version = (lib.importJSON ../apps/api/package.json).version;
        src = source [
          ../tsconfig.base.json
          ../apps/api/src
          ../apps/api/tsconfig.json
          ../apps/api/migrations
          ../apps/web/src
          ../apps/web/tsconfig.json
          ../apps/web/index.html
          ../apps/web/vite.config.ts
          ../packages/contracts/src
          ../packages/contracts/tsconfig.json
        ];
        pnpmDeps = pkgs.fetchPnpmDeps {
          pname = "shortlist";
          inherit pnpm;
          src = source [];
          fetcherVersion = 5;
          hash = "sha256-YYltCEO8bcVn2MhRyi+nQdbUrvjp1qVr7fsNlQq3YM0=";
        };

        nativeBuildInputs = [nodejs pnpm pkgs.pnpmConfigHook pkgs.makeWrapper];
        env.CI = true;

        buildPhase = ''
          runHook preBuild
          pnpm build
          runHook postBuild
        '';

        installPhase = ''
          runHook preInstall
          root="$out/libexec/shortlist"
          mkdir -p "$root" "$out/bin"

          # Install only the API and contracts closure in a clean workspace.
          # Preserve pnpm's relative links and the app's repository-relative paths.
          cp --parents package.json pnpm-*.yaml apps/{api,web}/package.json packages/contracts/package.json "$root"
          (cd "$root" && pnpm --filter '@shortlist/api...' install --prod --offline --frozen-lockfile --ignore-scripts)
          cp -r --parents apps/api/{dist,migrations} apps/web/dist packages/contracts/dist "$root"

          makeWrapper ${nodejs}/bin/node "$out/bin/shortlist" \
            --set NODE_ENV production \
            --run 'export DATA_DIR="''${DATA_DIR:-$PWD/data}"' \
            --add-flags "$root/apps/api/dist/server.js"
          makeWrapper ${nodejs}/bin/node "$out/bin/shortlist-migrate" \
            --add-flags "$root/apps/api/dist/cli/migrate.js"
          runHook postInstall
        '';

        doInstallCheck = true;
        installCheckPhase = ''
          runHook preInstallCheck
          cd "$out/libexec/shortlist/apps/api"
          test -s ../web/dist/index.html
          test -s migrations/0001_init.sql
          node --input-type=module <<'JS'
          import './dist/app.js';
          import './dist/cli/migrate.js';
          import { hash, verify } from '@node-rs/argon2';
          const value = 'native module check';
          if (!await verify(await hash(value), value)) process.exit(1);
          JS
          runHook postInstallCheck
        '';

        meta = {
          description = "Single-owner job discovery, resume matching and application tracking";
          mainProgram = "shortlist";
        };
      };
    };
  };
}
