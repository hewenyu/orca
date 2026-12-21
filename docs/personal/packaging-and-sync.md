# Packaging and Upstream Sync

Orca Personal packages from `hewenyu/orca` on the `personal` branch and all branches cut from `personal`.

## Brand Single Source of Truth

[personal-brand.json](../../src/shared/app-lifecycle/identity/personal-brand.json) is the canonical identity contract consumed across packaging, CLI launchers, updater feeds, uninstall hooks, and runtime startup:

| Field | Value | Isolation boundary |
|---|---|---|
| `productName` | `Orca Personal` | App bundle name (`.app`), window/menu name, Windows executable (`Orca Personal.exe`) |
| `appId` | `com.hewenyu.orca.personal` | macOS bundle ID, compile cache, launchd daemon/serve labels, ShipIt cache, Windows AUMID, TCC/notifications |
| `protocolScheme` | `orca-personal` | Deep-link handler (`orca-personal://`) separated from upstream `orca://` |
| `userDataDirName` | `orca-personal` | Packaged `userData`, CLI profile metadata, macOS bundle-coordination root |
| `devUserDataDirName` / `worktreeDevProfilesDirName` | `orca-dev-personal` / `orca-dev-personal-wt` | Local dev & per-worktree `userData` (retains `orca-dev` prefix for dev checks, isolated from upstream `orca-dev`) |
| `windowsLocalHostRootName` | `Orca Personal` | Windows relocated daemon host root (`%LOCALAPPDATA%\Orca Personal\`) and NSIS uninstall cleanup |
| `cliCommandName` / `devCliCommandName` | `orca-personal` / `orca-personal-dev` | Installed shell command (`/usr/local/bin/orca-personal`, `~/.local/bin/orca-personal`) separated from upstream `orca` |
| `publishOwner` / `publishRepo` / `releaseRepo` | `hewenyu` / `orca` / `hewenyu/orca` | Release publication and all auto-updater feeds (never `stablyai/orca`) |

Uninstall hooks isolate Linux `/usr/bin/orca-personal` + `/opt/Orca Personal`, Windows `OrcaPersonal.Markdown`/`OrcaPersonal.Tabular` ProgIDs + `%LOCALAPPDATA%\Orca Personal`, and exclude upstream Homebrew `orca` casks so uninstalling Personal never affects side-by-side upstream `Orca`.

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
