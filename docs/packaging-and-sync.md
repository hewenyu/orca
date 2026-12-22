# Packaging and Upstream Sync

Orca Personal packages from `hewenyu/orca` on the `personal` branch and branches cut from `personal`.

## Brand Single Source of Truth

[`personal-brand.json`](../src/shared/app-lifecycle/identity/personal-brand.json) defines the canonical identity consumed by packaging, CLI launchers, updater feeds, managed policies, uninstall hooks, and runtime startup:

| Field                                               | Value                                        | Isolation boundary                                                                                                                                              |
| --------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `productName`                                       | `Orca Personal`                              | App bundle name (`.app`), window/menu name, Windows executable (`Orca Personal.exe`)                                                                            |
| `appId`                                             | `com.hewenyu.orca.personal`                  | macOS bundle ID, managed preferences (`com.hewenyu.orca.personal.plist`), compile cache, launchd labels, ShipIt cache, Windows AUMID, TCC/notifications         |
| `protocolScheme`                                    | `orca-personal`                              | Deep-link handler (`orca-personal://`), isolated from upstream `orca://`                                                                                        |
| `userDataDirName`                                   | `orca-personal`                              | Packaged `userData`, CLI profile metadata, macOS bundle-coordination root                                                                                       |
| `devUserDataDirName` / `worktreeDevProfilesDirName` | `orca-dev-personal` / `orca-dev-personal-wt` | Local dev and per-worktree `userData` (retains `orca-dev` prefix for dev checks, isolated from upstream `orca-dev`)                                             |
| `windowsLocalHostRootName`                          | `Orca Personal`                              | Windows relocated daemon host root (`%LOCALAPPDATA%\Orca Personal\`) and NSIS uninstall cleanup                                                                 |
| `cliCommandName` / `devCliCommandName`              | `orca-personal` / `orca-personal-dev`        | Installed macOS/Linux command (`/usr/local/bin/orca-personal`, `/usr/local/bin/orca-personal-dev`, `~/.local/bin/orca-personal`), isolated from upstream `orca` |
| `publishOwner` / `publishRepo` / `releaseRepo`      | `hewenyu` / `orca` / `hewenyu/orca`          | Release publication, auto-updater feeds, in-app GitHub links, and plugin/skill metadata                                                                         |

Additional isolation contracts:

- **Cross-platform CLI launcher contract ([`runtime-compatibility.ts`](../src/cli/orchestration/recovery/runtime-compatibility.ts)):** Managed Orca terminals advertise their executable path in `ORCA_CLI_COMMAND`. When `ORCA_CLI_COMMAND` is set, CLI command resolution uses its basename (stripping `.exe`/`.cmd`). When unset, dev invocations (`ORCA_DEV_CLI_INVOCATION=1`, `ORCA_DEV_REPO_ROOT`, or `orca-dev*` `ORCA_USER_DATA_PATH`) resolve to `orca-personal-dev`. Packaged macOS and Linux installs resolve to `orca-personal`; packaged Windows installs ship and resolve to `orca` (`orca.exe`).
- **Managed enterprise policies ([`managed-policy-paths.ts`](../src/main/orca-profiles/managed-policy/managed-policy-paths.ts)):** macOS reads `com.hewenyu.orca.personal`, Windows reads `HKLM\SOFTWARE\Policies\Hewenyu\OrcaPersonal`, and Linux reads `/etc/orca-personal/managed-policy.json`.
- **macOS TCC prompt watch ([`macos-tcc-prompt-watch.ts`](../src/main/macos-permissions/macos-tcc-prompt-watch.ts)):** Watches only `com.hewenyu.orca.personal*` bundle IDs so side-by-side upstream `Orca.app` prompts never trigger false notices.
- **Windows code-signing publisher ([`electron-builder.config.cjs`](../config/electron-builder.config.cjs)):** `publisherName` stays omitted by default for unsigned fork builds and activates only when `ORCA_WINDOWS_PUBLISHER_NAMES` is set. Self-built installers therefore pass updater checks without Stably AI signing certificates.
- **Uninstall isolation:** Linux `/usr/bin/orca-personal` + `/opt/Orca Personal`, Windows `OrcaPersonal.*` ProgIDs + `%LOCALAPPDATA%\Orca Personal`, and exclusion of the upstream Homebrew `orca` cask keep side-by-side upstream `Orca` and shared `~/.orca/agent-hooks` intact.
- **Governance leak gate:** `pnpm run check:governance` runs [`verify-personal-brand-isolation.mjs`](../scripts/governance/verify-personal-brand-isolation.mjs) to reject `com.stablyai.orca`, `stablyai/orca`, and upstream managed-policy or publisher regressions.

## Build Commands

- macOS local bundle: `pnpm run build:mac` (`orca-personal-macos-<arch>.dmg`, `orca-personal-macos-<arch>-mac.zip`, `Orca Personal.app`; uses local development signing or ad-hoc, never cloud release credentials).
- macOS signed release (local or Kiln): `pnpm run build:mac:release` or `electron-builder --config config/electron-builder.config.cjs --mac dmg zip --arm64 --publish never` with `ORCA_MAC_RELEASE=1`.
- Unpacked directory build: `pnpm run build:unpack`.
- Windows installer: `pnpm run build:win` or `pnpm run build:win:arm64` (`orca-personal-windows-setup*.exe`).
- Linux packages: `pnpm run build:linux` (`orca-personal-linux*.AppImage`, `orca-personal` `.deb` and `.rpm`).

## Kiln CI and macOS Release Pipeline

CI and macOS Apple Silicon (`darwin/arm64`) releases run on self-hosted Kiln CI (`.kiln/workflows/` + `.kiln/runtimes.lock`):

- **Daily CI ([`.kiln/workflows/ci.yml`](../.kiln/workflows/ci.yml)):** Runs on `push` and `pull_request` targeting `personal` (no signing certificates). Installs locked `node`/`pnpm` runtimes, runs `check:governance`, entitlements/skills/localization checks, full typecheck (`typecheck:ci`), targeted core/release unit tests, and desktop/CLI/web build verification.
- **macOS Release ([`.kiln/workflows/release.yml`](../.kiln/workflows/release.yml)):** Triggered only by `v*` tags (`refs/tags/v*`) using Kiln's account-level `macos-release` environment (`DEVELOPER_ID_P12`, `DEVELOPER_ID_P12_PASSWORD`, `NOTARY_PASSWORD`, `APPLE_ID`) and repo-level `APPLE_TEAM_ID`. Never create a repo-level `macos-release` environment (it would shadow account-level credentials). Because Kiln jobs run with a fresh `HOME` and do not bundle Rust in `runtimes`, `release.yml` uses Runner-provided `cargo` when already working on `PATH` (`extraPath`) and otherwise bootstraps and caches minimal stable `rustup`/`cargo` in Kiln `toolcache` (`cargo-home`, `rustup-home`).
- **Signing & Notarization Contract:**
  - [`verify-macos-release-env.mjs`](../config/scripts/desktop-distribution/macos/verify-macos-release-env.mjs) accepts Kiln keychain mode (`CSC_KEYCHAIN` + `APPLE_KEYCHAIN` + `APPLE_KEYCHAIN_PROFILE` + `APPLE_TEAM_ID`, without `APPLE_ID` in step env) as well as legacy `CSC_LINK` + `APPLE_ID` and API-key modes.
  - [`macos-signing-identity.cjs`](../config/scripts/desktop-distribution/macos/macos-signing-identity.cjs), [`electron-builder.config.cjs`](../config/electron-builder.config.cjs), [`build-computer-macos.mjs`](../config/scripts/native-build/macos/build-computer-macos.mjs), and [`build-mac-local.mjs`](../config/scripts/desktop-distribution/macos/build-mac-local.mjs) isolate local builds from inherited cloud release variables (`CSC_*`, `APPLE_*`, `KILN_KEYCHAIN`, `ORCA_MAC_RELEASE`; local builds only accept `ORCA_LOCAL_SIGN_IDENTITY` / `ORCA_LOCAL_SIGN_KEYCHAIN`). Release builds enforce `Developer ID Application` matching `APPLE_TEAM_ID` (rejecting explicit non-Developer-ID or wrong-team identities) and defer pre-pack helper signing only when `CSC_LINK` is imported later by `electron-builder` before `afterPack`.
  - [`finalize-mac-release-artifacts.mjs`](../config/scripts/desktop-distribution/macos/finalize-mac-release-artifacts.mjs) verifies `Orca Personal.app` and nested helpers (`codesign`, `stapler`, `spctl`), signs/notarizes/staples `orca-personal-macos-arm64.dmg`, regenerates its `.blockmap`, stamps `minimumSystemVersion` onto `latest-mac.yml`, and verifies exact filenames, sizes, and SHA-512 hashes before Kiln Server publishes the 5 assets (`dmg`, `zip`, both `.blockmap`s, `latest-mac.yml`) to `hewenyu/orca` GitHub Release.
- **Cutting a Release:** Orca Personal uses its own `0.1.x` version sequence (`v0.1.0`, `v0.1.1`, ...; bump minor to `v0.2.0` only on explicit owner confirmation). Bump `package.json` `version` on `personal`, push `personal`, then push matching tag `v<version>` (`git tag -a vX.Y.Z -m "Release vX.Y.Z" && git push origin vX.Y.Z`).

## Branch and Upstream Sync Contract

- `origin`: `git@github.com:hewenyu/orca.git`.
- `upstream`: `https://github.com/stablyai/orca.git` (push disabled).
- `main`: clean fast-forward mirror of `upstream/main`; never commit Orca Personal changes directly to `main`.
- `personal`: long-lived integration and packaging branch. Cut feature branches from `personal` and open PRs against `personal`.
- Selective upstream sync procedure:

```sh
git fetch upstream
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout personal
git log --oneline personal..main
git cherry-pick <commit-sha>
```

Pull upstream fixes selectively via `git cherry-pick` rather than bulk-merging `main` into `personal`. That keeps stripped upstream modules and archived docs out of the fork. After cherry-picking, run `pnpm run check:governance`, `pnpm tc:node`, and `pnpm run check:changed` before pushing.
