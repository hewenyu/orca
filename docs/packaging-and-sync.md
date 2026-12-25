# Packaging and Upstream Sync

Sunshine packages from `hewenyu/orca` on the `personal` branch and branches cut from `personal`.

## Brand Single Source of Truth

[`personal-brand.json`](../src/shared/app-lifecycle/identity/personal-brand.json) defines the canonical identity consumed by packaging, CLI launchers, updater feeds, managed policies, uninstall hooks, and runtime startup:

| Field                                               | Value                                     | Isolation boundary                                                                                                                               |
| --------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `productName`                                       | `Sunshine`                                | App bundle name (`Sunshine.app`), window/menu name, Windows executable (`Sunshine.exe`)                                                          |
| `appId`                                             | `com.hewenyu.sunshine`                    | macOS bundle ID, managed preferences (`com.hewenyu.sunshine.plist`), compile cache, launchd labels, ShipIt cache, Windows AUMID, TCC             |
| `protocolScheme`                                    | `sunshine`                                | Deep-link handler (`sunshine://`), isolated from upstream `orca://`                                                                              |
| `userDataDirName`                                   | `sunshine`                                | Packaged `userData`, CLI profile metadata, macOS bundle-coordination root                                                                        |
| `devUserDataDirName` / `worktreeDevProfilesDirName` | `sunshine-dev` / `sunshine-dev-wt`        | Local dev and per-worktree `userData` (isolated from upstream `orca-dev`)                                                                        |
| `windowsLocalHostRootName`                          | `Sunshine`                                | Windows relocated daemon host root (`%LOCALAPPDATA%\Sunshine\`) and NSIS uninstall cleanup                                                       |
| `cliCommandName` / `devCliCommandName`              | `sunshine` / `sunshine-dev`               | Installed CLI commands (`/usr/local/bin/sunshine`, `/usr/local/bin/sunshine-dev`, `~/.local/bin/sunshine`, `sunshine.exe`), isolated from `orca` |
| `cliCommandEnvVar`                                  | `SUNSHINE_CLI_COMMAND`                    | Session CLI executable override, isolated from upstream `ORCA_CLI_COMMAND`                                                                       |
| `cliSkillName` / `orchestrationSkillName`           | `sunshine-cli` / `sunshine-orchestration` | Bundled skill directories (`~/.agents/skills/sunshine-*`) shipped with `aliases: []`, coexisting with upstream `orca-cli` / `orchestration`      |
| `publishOwner` / `publishRepo` / `releaseRepo`      | `hewenyu` / `orca` / `hewenyu/orca`       | Release publication, auto-updater feeds, in-app GitHub links, and plugin/skill metadata                                                          |

Additional isolation contracts:

- **Cross-platform CLI launcher contract ([`runtime-compatibility.ts`](../src/cli/orchestration/recovery/runtime-compatibility.ts)):** Managed Sunshine terminals and skill stubs resolve `SUNSHINE_CLI_COMMAND` first (ignoring upstream `ORCA_CLI_COMMAND` when running side by side with `Orca.app`). When unset, dev checkouts (`ORCA_DEV_CLI_INVOCATION=1`, `ORCA_DEV_REPO_ROOT`, or `sunshine-dev*` `ORCA_USER_DATA_PATH`) resolve to `sunshine-dev`; packaged builds resolve to `sunshine` (`sunshine.exe` on Windows).
- **Bundled skills coexistence ([`generate-bundled-skill-guides.mjs`](../config/scripts/skills/bundle-generation/generate-bundled-skill-guides.mjs), [`bundled-skill-renames.json`](../src/shared/skills/bundled/bundled-skill-renames.json)):** Sunshine ships only `sunshine-cli` and `sunshine-orchestration` (`orca-per-workspace-env` is excluded in Phase 1). Neither skill aliases upstream `orca-cli` or `orchestration`, so installing or updating Sunshine skills never modifies upstream Orca's `~/.agents/skills/` copies. [`released-digests.json`](../resources/skills/released-digests.json) stays strictly add-only.
- **Managed enterprise policies ([`managed-policy-paths.ts`](../src/main/orca-profiles/managed-policy/managed-policy-paths.ts)):** macOS reads `com.hewenyu.sunshine`, Windows reads `HKLM\SOFTWARE\Policies\Hewenyu\Sunshine`, and Linux reads `/etc/sunshine/managed-policy.json`.
- **macOS TCC prompt watch ([`macos-tcc-prompt-watch.ts`](../src/main/macos-permissions/macos-tcc-prompt-watch.ts)):** Watches only `com.hewenyu.sunshine*` bundle IDs so side-by-side upstream `Orca.app` prompts never trigger false notices.
- **Windows code-signing publisher ([`electron-builder.config.cjs`](../config/electron-builder.config.cjs)):** `publisherName` stays omitted by default for unsigned fork builds and activates only when `ORCA_WINDOWS_PUBLISHER_NAMES` is set.
- **Uninstall isolation:** Linux `/usr/bin/sunshine` + `/opt/Sunshine`, Windows `Sunshine.*` ProgIDs + `%LOCALAPPDATA%\Sunshine`, and exclusion of the upstream Homebrew `orca` cask keep side-by-side upstream `Orca` and shared `~/.orca/agent-hooks` intact.
- **Governance leak gate:** `pnpm run check:governance` runs [`verify-personal-brand-isolation.mjs`](../scripts/governance/verify-personal-brand-isolation.mjs) to reject `com.stablyai.orca`, `stablyai/orca`, legacy `Orca Personal` identifiers, and upstream managed-policy or publisher regressions.

## Build Commands and Packaging Slim-Down

- macOS local bundle: `pnpm run build:mac` (`sunshine-macos-<arch>.dmg`, `sunshine-macos-<arch>-mac.zip`, `Sunshine.app`; local dev or ad-hoc signing only).
- macOS signed release (local or Kiln): `pnpm run build:mac:release` or `electron-builder --config config/electron-builder.config.cjs --mac dmg zip --arm64 --publish never` with `ORCA_MAC_RELEASE=1`.
- Unpacked / Windows / Linux builds: `pnpm run build:unpack`, `pnpm run build:win` (`build:win:arm64`), `pnpm run build:linux`.
- **macOS `arm64` packaging slim-down ([`electron-builder.config.cjs`](../config/electron-builder.config.cjs), [`packaged-runtime-node-modules.cjs`](../config/packaged-runtime-node-modules.cjs), [`bundled-ripgrep-resources.cjs`](../config/bundled-ripgrep-resources.cjs), [`build-native-for-platform.mjs`](../config/scripts/native-build/composition/build-native-for-platform.mjs)):** Excludes stripped resources — `orcad-template`, `relay`, `agent-browser`, `serve-sim` (`inspect-webkit`), `Sunshine Computer Use.app`, `transcribe-cpp`, bundled plugin launch/typings, `heic-to`, `pdfjs-dist`, and `ssh2` (now zero bare imports; `tweetnacl` remains while `out/main` references it). `out/mobile-web` stays bundled, unpacked, and manifest-verified for phone pairing. `bundledRipgrepExtraResourcesForPlatform()` ships only the target `${platform}-${arch}` `ripgrep` binary, and [`finalize-mac-release-artifacts.mjs`](../config/scripts/desktop-distribution/macos/finalize-mac-release-artifacts.mjs) verifies only shipped helpers (`Sunshine Menu Bar.app`, `Sunshine Agents.app`, and standalone macOS helpers).

## Kiln CI and macOS Release Pipeline

For NSH, follow [the native build, pairing and signed update guide](reference/nsh-distribution.md). The NSH workflow runs separately on manual dispatch.

CI and macOS Apple Silicon (`darwin/arm64`) releases run on self-hosted Kiln CI (`.kiln/workflows/` + `.kiln/runtimes.lock`):

- **Daily CI ([`.kiln/workflows/ci.yml`](../.kiln/workflows/ci.yml)):** Runs on `push` and `pull_request` targeting `personal` (no signing certificates). Installs locked `node`/`pnpm` runtimes, runs `check:governance`, entitlements/skills/localization checks, `typecheck:ci`, targeted core/release unit tests, and desktop/CLI/web build verification.
- **macOS Release ([`.kiln/workflows/release.yml`](../.kiln/workflows/release.yml)):** Triggered only by `v*` tags (`refs/tags/v*`) using Kiln's account-level `macos-release` environment (`DEVELOPER_ID_P12`, `DEVELOPER_ID_P12_PASSWORD`, `NOTARY_PASSWORD`, `APPLE_ID`) and repo-level `APPLE_TEAM_ID` (never shadow it with a repo-level `macos-release` environment). Installs `mobile/` dependencies (`pnpm -C mobile install --frozen-lockfile`) so `pnpm run build:release` builds and verifies `out/mobile-web`, while skipping `pinned-node-downloads.mjs` and `verify:computer-native`. Caches `pnpm-store`, `cargo-home`, `rustup-home`, `electron-cache`, `electron-builder-cache`, `node-runtime-cache`, and `node-gyp-cache` in Kiln `toolcache`, and points `ELECTRON_MIRROR` / `ELECTRON_BUILDER_BINARIES_MIRROR` at `npmmirror.com` (with upstream GitHub fallback on native runtime setup). Uses Runner `cargo` on `PATH` when available, otherwise bootstraps minimal stable `rustup`/`cargo` into `toolcache`.
- **Signing & Notarization Contract:**
  - [`verify-macos-release-env.mjs`](../config/scripts/desktop-distribution/macos/verify-macos-release-env.mjs) accepts Kiln keychain mode (`CSC_KEYCHAIN` + `APPLE_KEYCHAIN` + `APPLE_KEYCHAIN_PROFILE` + `APPLE_TEAM_ID`) as well as legacy `CSC_LINK` + `APPLE_ID` and API-key modes.
  - [`macos-signing-identity.cjs`](../config/scripts/desktop-distribution/macos/macos-signing-identity.cjs), [`electron-builder.config.cjs`](../config/electron-builder.config.cjs), and [`build-mac-local.mjs`](../config/scripts/desktop-distribution/macos/build-mac-local.mjs) isolate local builds from cloud release env vars (`CSC_*`, `APPLE_*`, `KILN_KEYCHAIN`, `ORCA_MAC_RELEASE`). Release builds enforce `Developer ID Application` matching `APPLE_TEAM_ID`.
  - [`finalize-mac-release-artifacts.mjs`](../config/scripts/desktop-distribution/macos/finalize-mac-release-artifacts.mjs) verifies `Sunshine.app` and nested helpers (`codesign`, `stapler`, `spctl`), signs/notarizes/staples `sunshine-macos-arm64.dmg`, regenerates its `.blockmap`, stamps `minimumSystemVersion` onto `latest-mac.yml`, and checks sizes and SHA-512 hashes before Kiln publishes the 5 assets (`dmg`, `zip`, both `.blockmap`s, `latest-mac.yml`) to `hewenyu/orca`.
- **Cutting a Release:** Sunshine uses `0.1.x` (`v0.1.0`, `v0.1.1`, ...; bump minor to `v0.2.0` only on explicit owner confirmation). Bump `package.json` `version` on `personal`, push `personal`, then push matching tag `v<version>`.

## Branch and Upstream Sync Contract

- `origin`: `git@github.com:hewenyu/orca.git`; `upstream`: `https://github.com/stablyai/orca.git` (push disabled).
- `main`: clean fast-forward mirror of `upstream/main`; never commit Sunshine changes directly to `main`.
- `personal`: long-lived integration and packaging branch. Cut feature branches from `personal` and open PRs against `personal`.
- Selective upstream sync:

```sh
git fetch upstream
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout personal
git log --oneline personal..main
git cherry-pick <commit-sha>
```

Pull upstream fixes selectively via `git cherry-pick` rather than bulk-merging `main` into `personal`, then run `pnpm run check:governance`, `pnpm tc:node`, and `pnpm run check:changed` before pushing.
