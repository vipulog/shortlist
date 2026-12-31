{
  self,
  inputs,
  lib,
  ...
}: {
  perSystem = {
    pkgs,
    self',
    system,
    ...
  }: let
    evaluate = settings:
      (inputs.nixpkgs.lib.nixosSystem {
        modules = [
          self.nixosModules.default
          {
            nixpkgs.hostPlatform = system;
            services.shortlist = settings;
          }
        ];
      }).config;
    disabled = evaluate {};
    external = evaluate {
      enable = true;
      database.createLocally = false;
      environmentFile = "/run/secrets/shortlist";
      publicOrigin = "https://jobs.example.org";
    };
    service = external.systemd.services.shortlist;
  in {
    checks =
      {package = self'.packages.shortlist;}
      // lib.optionalAttrs (system == "x86_64-linux") {
        nixos =
          assert !(disabled.systemd.services ? shortlist);
          assert !disabled.services.postgresql.enable;
          assert !external.services.postgresql.enable;
          assert !(service.environment ? DATABASE_URL);
          assert service.serviceConfig.EnvironmentFile == "/run/secrets/shortlist";
          assert service.environment.APP_ORIGINS == "https://jobs.example.org";
          assert service.environment.COOKIE_SECURE == "true";
            pkgs.testers.runNixOSTest {
              name = "shortlist";
              nodes.machine = {
                imports = [self.nixosModules.shortlist];
                environment.etc."resume.pdf".source = ../apps/api/tests/fixtures/sample-valid.pdf;
                services.postgresql = {
                  package = pkgs.postgresql_17;
                  settings.port = 5433;
                };
                services.shortlist = {
                  enable = true;
                  port = 3100;
                  ownerTimeZone = "Europe/Berlin";
                };
              };

              testScript = ''
                import json

                origin = "http://127.0.0.1:3100"
                pdf = "/etc/resume.pdf"
                ready = f"curl -fsS {origin}/api/readyz"
                machine.wait_for_unit("shortlist.service")
                machine.wait_until_succeeds(ready)
                machine.succeed(f"curl -fsS {origin}/setup | grep /assets/")

                with subtest("Create the owner on a migrated database and upload a PDF"):
                    owner = machine.succeed(
                        f"curl -fsS -c /tmp/session -H 'Origin: {origin}' "
                        """--json '{"email":"owner@example.org","password":"local-test"}' """
                        f"{origin}/api/auth/setup"
                    )
                    assert json.loads(owner)["ownerTz"] == "Europe/Berlin"
                    resume = machine.succeed(
                        f"curl -fsS -b /tmp/session -H 'Origin: {origin}' "
                        f"-F label=Test -F file=@{pdf} {origin}/api/resumes"
                    )
                    download = f"{origin}/api/resumes/{json.loads(resume)['id']}/file"

                with subtest("A restart preserves the session and private file"):
                    machine.succeed("systemctl restart shortlist.service")
                    machine.wait_until_succeeds(ready)
                    status = machine.succeed(f"curl -sS -o /dev/null -w '%{{http_code}}' {download}")
                    assert status.strip() == "401"
                    machine.succeed(f"curl -fsS -b /tmp/session {download} | cmp - {pdf}")
              '';
            };
      };
  };
}
