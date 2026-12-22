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

- macOS local bundle: `pnpm run build:mac` (`orca-personal-macos-<arch>.dmg`, `Orca Personal.app`).
- Unpacked directory build: `pnpm run build:unpack`.
- Windows installer: `pnpm run build:win` or `pnpm run build:win:arm64` (`orca-personal-windows-setup*.exe`).
- Linux packages: `pnpm run build:linux` (`orca-personal-linux*.AppImage`, `orca-personal` `.deb` and `.rpm`).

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
