# Packaging and Upstream Sync

Orca Personal packages from `hewenyu/orca` on the `personal` branch and all branches cut from `personal`.

## Brand Single Source of Truth

[personal-brand.json](../../src/shared/app-lifecycle/identity/personal-brand.json) is the canonical identity contract consumed across packaging, CLI launchers, updater feeds, managed policies, uninstall hooks, and runtime startup:

| Field | Value | Isolation boundary |
|---|---|---|
| `productName` | `Orca Personal` | App bundle name (`.app`), window/menu name, Windows executable (`Orca Personal.exe`) |
| `appId` | `com.hewenyu.orca.personal` | macOS bundle ID, managed preferences (`com.hewenyu.orca.personal.plist`), compile cache, launchd labels, ShipIt cache, Windows AUMID, TCC/notifications |
| `protocolScheme` | `orca-personal` | Deep-link handler (`orca-personal://`) separated from upstream `orca://` |
| `userDataDirName` | `orca-personal` | Packaged `userData`, CLI profile metadata, macOS bundle-coordination root |
| `devUserDataDirName` / `worktreeDevProfilesDirName` | `orca-dev-personal` / `orca-dev-personal-wt` | Local dev & per-worktree `userData` (retains `orca-dev` prefix for dev checks, isolated from upstream `orca-dev`) |
| `windowsLocalHostRootName` | `Orca Personal` | Windows relocated daemon host root (`%LOCALAPPDATA%\Orca Personal\`) and NSIS uninstall cleanup |
| `cliCommandName` / `devCliCommandName` | `orca-personal` / `orca-personal-dev` | Installed shell command (`/usr/local/bin/orca-personal`, `/usr/local/bin/orca-personal-dev`, `~/.local/bin/orca-personal`) separated from upstream `orca` |
| `publishOwner` / `publishRepo` / `releaseRepo` | `hewenyu` / `orca` / `hewenyu/orca` | Release publication, auto-updater feeds, in-app GitHub/support links, and plugin/skill metadata (never `stablyai/orca`) |

Additional isolation contracts:

- **Managed enterprise policies (`managed-policy-paths.ts`):** macOS reads `com.hewenyu.orca.personal`, Windows reads `HKLM\SOFTWARE\Policies\Hewenyu\OrcaPersonal`, and Linux reads `/etc/orca-personal/managed-policy.json`.
- **macOS TCC prompt watch (`macos-tcc-prompt-watch.ts`):** Watches only `com.hewenyu.orca.personal*` bundle IDs so side-by-side upstream `Orca.app` prompts never trigger false notices.
- **Windows code-signing publisher (`config/electron-builder.config.cjs`):** `publisherName` is omitted by default for unsigned/fork builds and only set when `ORCA_WINDOWS_PUBLISHER_NAMES` is provided, preventing fork updaters from rejecting self-built installers.
- **Uninstall isolation:** Linux `/usr/bin/orca-personal` + `/opt/Orca Personal`, Windows `OrcaPersonal.*` ProgIDs + `%LOCALAPPDATA%\Orca Personal`, and upstream Homebrew `orca` cask exclusion preserve side-by-side upstream `Orca` and shared `~/.orca/agent-hooks`.
- **Governance leak gate:** `npm run check:governance` runs `scripts/governance/verify-personal-brand-isolation.mjs` to catch `com.stablyai.orca`, `stablyai/orca`, and upstream managed-policy/publisher regressions on every upstream merge.

## Build Commands

- macOS local bundle: `pnpm run build:mac` (`orca-personal-macos-<arch>.dmg`, `Orca Personal.app`).
- Unpacked directory build: `pnpm run build:unpack`.
- Windows installer: `pnpm run build:win` / `pnpm run build:win:arm64` (`orca-personal-windows-setup*.exe`).
- Linux packages: `pnpm run build:linux` (`orca-personal-linux*.AppImage`, `orca-personal` `.deb` / `.rpm`).

## Branch and Upstream Sync Contract

- `origin`: `git@github.com:hewenyu/orca.git`.
- `upstream`: `https://github.com/stablyai/orca.git` (push disabled).
- `main`: clean mirror of `upstream/main`; never commit personal changes directly to `main`.
- `personal`: long-lived integration and packaging base branch. All feature branches cut from `personal` and open PRs targeting `personal`.
- Upstream sync procedure:

```sh
git fetch upstream
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout personal && git merge main
```

After merging upstream, run `pnpm run check:governance`, `pnpm tc:node`, and `pnpm run check:changed` before pushing.
