{moduleWithSystem, ...}: {
  flake.nixosModules = rec {
    default = shortlist;

    shortlist = moduleWithSystem (
      {self', ...}: {
        lib,
        config,
        ...
      }: let
        cfg = config.services.shortlist;
        localDB = cfg.database.createLocally;
        dbPort = toString config.services.postgresql.settings.port;
        port = toString cfg.port;
      in {
        options.services.shortlist = {
          enable = lib.mkEnableOption "the Shortlist owner workspace";

          package = lib.mkOption {
            type = lib.types.package;
            default = self'.packages.shortlist;
            defaultText = lib.literalExpression "shortlist.packages.\${system}.shortlist";
            description = "Shortlist package providing shortlist and shortlist-migrate.";
          };

          port = lib.mkOption {
            type = lib.types.ints.between 1024 65535;
            default = 3000;
            description = "Unprivileged HTTP port on 127.0.0.1.";
          };

          publicOrigin = lib.mkOption {
            type = lib.types.nullOr (lib.types.strMatching "https://[^[:space:]/?#@,*]+");
            default = null;
            example = "https://jobs.example.org";
            description = ''
              Canonical HTTPS origin of a trusted reverse proxy, with no trailing slash.
              Enables Secure cookies. Leave unset for private HTTP setup on loopback.
            '';
          };

          ownerTimeZone = lib.mkOption {
            type = lib.types.nonEmptyStr;
            default = "UTC";
            example = "Europe/Berlin";
            description = "IANA time zone for owner dates and follow-ups.";
          };

          database.createLocally = lib.mkOption {
            type = lib.types.bool;
            default = true;
            description = ''
              Create the shortlist database and matching PostgreSQL role on this
              host using local peer authentication. Disable to supply DATABASE_URL
              via environmentFile instead.
            '';
          };

          environmentFile = lib.mkOption {
            type = lib.types.nullOr lib.types.externalPath;
            default = null;
            example = "/run/secrets/shortlist";
            description = ''
              Absolute path to a trusted systemd environment file outside the Nix
              store for provider credentials, optional limits and external database
              access. Values override the unit environment.
            '';
          };
        };

        config = lib.mkIf cfg.enable {
          assertions = [
            {
              assertion = localDB || cfg.environmentFile != null;
              message = "services.shortlist.environmentFile must supply DATABASE_URL when database.createLocally is false.";
            }
          ];

          users.groups.shortlist = {};
          users.users.shortlist = {
            isSystemUser = true;
            group = "shortlist";
          };

          services.postgresql = lib.mkIf localDB {
            enable = true;
            ensureDatabases = ["shortlist"];
            ensureUsers = [
              {
                name = "shortlist";
                ensureDBOwnership = true;
              }
            ];
          };

          systemd.services.shortlist = {
            description = "Shortlist owner workspace";
            wantedBy = ["multi-user.target"];
            # The target includes the oneshot database and role setup.
            after = ["network.target"] ++ lib.optional localDB "postgresql.target";
            requires = lib.optional localDB "postgresql.target";

            environment = {
              NODE_ENV = "production";
              HOST = "127.0.0.1";
              PORT = port;
              DATA_DIR = "/var/lib/shortlist";
              OWNER_TZ = cfg.ownerTimeZone;
              APP_ORIGINS =
                if cfg.publicOrigin == null
                then "http://127.0.0.1:${port},http://localhost:${port}"
                else cfg.publicOrigin;
              COOKIE_SECURE = lib.boolToString (cfg.publicOrigin != null);
              DATABASE_URL = lib.mkIf localDB "postgresql://shortlist@localhost:${dbPort}/shortlist?host=/run/postgresql";
            };

            serviceConfig = {
              User = "shortlist";
              Group = "shortlist";
              StateDirectory = "shortlist";
              StateDirectoryMode = "0700";
              UMask = "0077";
              EnvironmentFile = lib.mkIf (cfg.environmentFile != null) cfg.environmentFile;
              ExecStartPre = "${cfg.package}/bin/shortlist-migrate";
              ExecStart = "${cfg.package}/bin/shortlist";
              Restart = "on-failure";
              RestartSec = "5s";
              TimeoutStopSec = "1min";

              NoNewPrivileges = true;
              CapabilityBoundingSet = "";
              PrivateTmp = true;
              PrivateDevices = true;
              ProtectHome = true;
              ProtectSystem = "strict";
              ProtectControlGroups = true;
              ProtectKernelModules = true;
              ProtectKernelTunables = true;
              RestrictAddressFamilies = ["AF_UNIX" "AF_INET" "AF_INET6" "AF_NETLINK"];
              RestrictSUIDSGID = true;
            };
          };
        };
      }
    );
  };
}
