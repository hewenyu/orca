# Packaging and Upstream Sync

Sunshine packages from `hewenyu/orca` on the `personal` branch and branches cut from `personal`. Supported desktop targets are **macOS `arm64`** (`darwin/arm64`) and **Linux `x86_64` / `arm64`** (`linux/x86_64`, `linux/aarch64`).

## Brand Single Source of Truth

[`personal-brand.json`](../v2/brand/personal-brand.json) defines canonical fork identity, mirrored in `cpp/src/common/brand.hpp`:

| Field                                          | Value                                     | Isolation boundary                                                                                |
| ---------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `productName`                                  | `Sunshine`                                | App bundle (`Sunshine.app`), launcher binary (`Sunshine`), window/menu title                      |
| `appId`                                        | `com.hewenyu.sunshine`                    | macOS bundle ID, Linux `.desktop` ID (`com.hewenyu.sunshine.nsh.desktop`), managed preferences    |
| `protocolScheme`                               | `sunshine`                                | Deep-link handler (`sunshine://pair?code=...`; parser also accepts legacy `orca://pair?code=...`) |
| `userDataDirName`                              | `sunshine`                                | Default profile `~/.sunshine` ([CLI overrides](development.md#dev-profiles))                      |
| `cliCommandName` / `devCliCommandName`         | `sunshine` / `sunshine-dev`               | Installed CLI at `~/.local/bin/sunshine`                                                          |
| `cliCommandEnvVar`                             | `SUNSHINE_CLI_COMMAND`                    | Session CLI executable override (`SUNSHINE_*` + `ORCA_*` compat aliases exported)                 |
| `cliSkillName` / `orchestrationSkillName`      | `sunshine-cli` / `sunshine-orchestration` | Bundled skills shipped with zero upstream aliases                                                 |
| `publishOwner` / `publishRepo` / `releaseRepo` | `hewenyu` / `orca` / `hewenyu/orca`       | Release publication, update feeds, and repo metadata                                              |

Runtime isolation and compatibility:

- **Runtime files:** `sunshine-runtime.json`, `sunshine-runtime.sock`, `sunshine-devices.json`, `sunshine-e2ee-keypair.json`.
- **E2EE protocol:** `sunshine-mobile-e2ee` (client and server also accept `orca-mobile-e2ee`).
- **Project config:** Reads/writes `<repo>/.sunshine/orchestration.json` (schema v2), `<repo>/sunshine.yaml`, and `<repo>/.sunshine/issue-command`; read-only fallback to `<repo>/.orca/orchestration.json` (with v1 → v2 upgrade), `<repo>/orca.yaml`, `<repo>/.orca/issue-command`, and `~/.orca/keybindings.json`.
- **Governance leak gate:** `pnpm run check:governance` runs [`verify-personal-brand-isolation.mjs`](../scripts/governance/verify-personal-brand-isolation.mjs) to reject `com.stablyai.orca`, `stablyai/orca`, legacy `Orca Personal` identifiers, and upstream managed-policy or publisher leaks across `cpp/src`, `v2`, `docs`, `scripts`, `.kiln/workflows/*`, and `package.json`.

## Packaged Bundle Layout

`v2/scripts/package-desktop.mjs` builds `cpp/build` with CMake + Ninja (`-DCMAKE_OSX_ARCHITECTURES=arm64` on macOS) and embeds only the C++20 executables beside the NSH v0.6.1 UI — **zero** `out/runtimes` or `out/orcad`:

- **Linux (`Sunshine-<version>-linux-{x86_64,aarch64}.tar.gz`):**
  - `Sunshine/Sunshine` (C++20 launcher)
  - `Sunshine/sunshine-ui` (NSH desktop runner)
  - `Sunshine/v2/bin/{sunshined,sunshine-headless-daemon -> sunshined,sunshine,sunshine-keep-awake}`
  - `Sunshine/register-linux` and `Sunshine/com.hewenyu.sunshine.desktop`
- **macOS `arm64` (`Sunshine.app` → `sunshine-macos-arm64.dmg` / `sunshine-macos-arm64-mac.zip`):**
  - `Contents/MacOS/{Sunshine,sunshine-ui}`
  - `Contents/Resources/v2/bin/{sunshined,sunshine-headless-daemon -> sunshined,sunshine,sunshine-keep-awake}`
  - `Contents/Resources/AppIcon.icns`

## Installed command

Installation links the command in the identity table to the CLI beside the running daemon. Installation and removal return `conflict` if another file, directory or link occupies that path. When switching builds, remove the old link from its original build first or inspect it manually. Removal only accepts the direct link to the current executable.

`sunshine open` locates the desktop using the package layout above. When `ORCA_BACKGROUND_LAUNCH=1`, `sunshine open --json` reports the resolved `launcherPath` or `null` without starting a window.

## Try a Linux package with a separate profile

The desktop discovers its daemon under the home directory. Setting `SUNSHINE_USER_DATA` alone can still open your usual desktop profile. Back up your existing data before testing a build that migrates the chat database.

From the directory containing the extracted `Sunshine/` folder, run the following in a graphical session.

```bash
trial=$(mktemp -d) || exit 1
printf 'Trial home %s\n' "$trial"
HOME="$trial" XDG_CONFIG_HOME="$trial/config" XDG_CACHE_HOME="$trial/cache" \
  XDG_DATA_HOME="$trial/data" XDG_STATE_HOME="$trial/state" ./Sunshine/Sunshine
```

The profile is now under `$trial/.sunshine`. Keep this directory while the daemon or terminals are running. This separates desktop settings and history. It still uses your OS account and may inherit agent configuration or credentials. Use a separate OS account for stronger isolation.

## Kiln CI and macOS Release Pipeline

See [the NSH distribution guide](reference/nsh-distribution.md) for Android/iOS builds, LAN pairing, and signed update manifests.

- **Daily CI ([`.kiln/workflows/ci.yml`](../.kiln/workflows/ci.yml)):** Runs on `push` / `pull_request` to `personal` across `darwin/arm64`, `linux/amd64`, and `linux/arm64`. Runs `check:governance`, `verify:macos-entitlements` (on macOS), CMake + Ninja C++20 build & `ctest`, `pnpm run verify:harnesses`, `v2/scripts/ci.mjs`, and ad-hoc DMG packaging on macOS.
- **Multi-target NSH ([`.kiln/workflows/nsh.yml`](../.kiln/workflows/nsh.yml)):** Manual dispatch for `linux-amd64`, `linux-arm64`, `android`, `macos`, and `ios`.
- **macOS Release ([`.kiln/workflows/release.yml`](../.kiln/workflows/release.yml)):** Triggered by `v*` tags using Kiln's `macos-release` environment. Validates matching versions across `package.json`, `v2/desktop/nsh.json`, `v2/mobile/nsh.json`, and `RELEASE_TAG`, verifies credentials via [`v2/scripts/macos/verify-macos-release-env.mjs`](../v2/scripts/macos/verify-macos-release-env.mjs) and [`v2/scripts/macos/macos-signing-identity.cjs`](../v2/scripts/macos/macos-signing-identity.cjs), applies [`v2/brand/macos/entitlements.mac.plist`](../v2/brand/macos/entitlements.mac.plist), signs/notarizes/staples `Sunshine.app` and `sunshine-macos-arm64.dmg` inside-out via [`v2/scripts/release-macos.mjs`](../v2/scripts/release-macos.mjs), and publishes `sunshine-macos-arm64.dmg` and `sunshine-macos-arm64-mac.zip`.
- **Cutting a Release:** Keep `package.json`, `v2/desktop/nsh.json`, and `v2/mobile/nsh.json` versions identical, push `personal`, then push tag `v<version>`.

## Branch and Upstream Sync Contract

- `origin`: `git@github.com:hewenyu/orca.git`; `upstream`: `https://github.com/stablyai/orca.git` (push disabled).
- `main`: clean fast-forward mirror of `upstream/main`; never commit Sunshine changes directly to `main`.
- `personal`: integration and packaging branch. Cut feature branches from `personal` and open PRs against `personal`.
- Pull selected upstream fixes via `git cherry-pick` rather than bulk-merging `main` into `personal`, then run `pnpm run check:governance`, `ctest --test-dir cpp/build --output-on-failure`, and `pnpm run verify:harnesses` before pushing.
