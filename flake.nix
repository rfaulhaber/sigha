{
  description = "SFDC in-browser formula analyzer";

  inputs = {
    flake-parts.url = "github:hercules-ci/flake-parts";
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    sfdx-nix.url = "github:rfaulhaber/sfdx-nix";
    git-hooks = {
      url = "github:cachix/git-hooks.nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = inputs @ {flake-parts, ...}:
    flake-parts.lib.mkFlake {inherit inputs;} {
      imports = [inputs.git-hooks.flakeModule];

      systems = [
        "x86_64-linux"
        "aarch64-darwin"
        "aarch64-linux"
      ];

      perSystem = {
        config,
        pkgs,
        inputs',
        ...
      }: let
        nodejs = pkgs.nodejs_26;
        jdk = pkgs.jdk21;
        # Playwright's official browser bundles from nixpkgs (patched to run on
        # NixOS, plain prebuilt binaries elsewhere). The nixpkgs playwright-driver
        # version must match the npm `playwright` version, or the revision lookup
        # under PLAYWRIGHT_BROWSERS_PATH fails.
        browsers = pkgs.playwright-driver.browsers.override {
          withFirefox = false;
          withWebkit = false;
          withFfmpeg = false;
        };
      in {
        formatter = pkgs.alejandra;

        # Pre-commit hooks, installed into .git/hooks on shell entry.
        # prettier/eslint run the repo-pinned binaries via pnpm exec, not
        # nixpkgs' copies — tool versions outside package.json have already
        # produced phantom failures here once. Heavier gates (typecheck,
        # tests) stay in the pre-PR gauntlet and CI, keeping commits fast.
        pre-commit = {
          # The pnpm-backed hooks need node_modules, which the Nix build
          # sandbox does not have, so they cannot run as a `nix flake check`.
          check.enable = false;
          settings.hooks = {
            prettier-pinned = {
              enable = true;
              name = "prettier (repo-pinned)";
              # --ignore-unknown + .prettierignore do the file filtering.
              entry = "pnpm exec prettier --write --ignore-unknown";
            };
            eslint-pinned = {
              enable = true;
              name = "eslint (repo-pinned)";
              # --no-warn-ignored: files covered by eslint.config.js ignores
              # arrive as explicit arguments here and must not warn (which
              # --max-warnings 0 would turn into a failure).
              entry = "pnpm exec eslint --max-warnings 0 --no-warn-ignored";
              files = "\\.m?[jt]sx?$";
            };
            alejandra.enable = true;
            check-merge-conflicts.enable = true;
          };
        };

        devShells.default = pkgs.mkShell {
          packages = [
            nodejs
            (pkgs.pnpm.override {nodejs-slim = pkgs.nodejs-slim_26;})
            inputs'.sfdx-nix.packages.default
            pkgs.prettier
            # The WS4 differential fuzzer (oracle/fuzz) drives the JVM oracle
            # from node in one process; without a JDK here it needs FUZZ_JAVA
            # pointed at the .#oracle shell.
            jdk
          ];

          env = {
            PLAYWRIGHT_BROWSERS_PATH = "${browsers}";
            PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          };

          shellHook = config.pre-commit.installationScript;
        };

        # Toolchain for the JVM conformance oracle harness (oracle/README.md).
        devShells.oracle = pkgs.mkShell {
          packages = [
            jdk
            (pkgs.maven.override {jdk_headless = jdk;})
            pkgs.git
            # oracle-probe FILE — evaluate a probe file against the built
            # harness (probe paths resolve relative to the caller's directory).
            (pkgs.writeShellApplication {
              name = "oracle-probe";
              runtimeInputs = [pkgs.git jdk];
              text = ''
                root="$(git rev-parse --show-toplevel)"
                exec java -cp "$root/oracle/target/classes:$(cat "$root/oracle/cp.txt")" OracleHarness "$@"
              '';
            })
          ];

          env.JAVA_HOME = "${jdk.home}";
        };
      };
    };
}
