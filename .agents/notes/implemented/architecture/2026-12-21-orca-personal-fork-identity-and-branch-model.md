# Agent Note: Dedicated personal branch and Orca Personal identity, not modifying main or sharing com.stablyai.orca

Status: implemented

## Problem

This fork customizes Orca into a personal multi-agent IDE while continuing to pull new upstream capabilities from `stablyai/orca`. Developing directly on `main` creates constant rebase friction against `upstream/main`, and packaging with upstream's `Orca` / `com.stablyai.orca` identity causes macOS/Windows/Linux bundle collisions, shared `userData` corruption, launchd daemon label clashes, `orca://` URL hijacking, and auto-updater overwrites from `stablyai/orca`.

## Decision

Keep `main` as a clean fast-forward mirror of `upstream/main` and run all customization, PRs, and packaging on a dedicated `personal` branch. Centralize all fork identity fields in [personal-brand.json](../../../../src/shared/app-lifecycle/identity/personal-brand.json) (`Orca Personal`, `com.hewenyu.orca.personal`, `orca-personal://`, `orca-personal`, `orca-dev-personal`, `orca-dev-personal-wt`, `hewenyu/orca`) and wire it across packaging (`config/electron-builder.config.cjs`, `config/windows-package-architecture.cjs`, `config/build-plugins/main-cjs-entry-shim.ts`, `config/nsis/orca-installer-hooks.nsh`, `resources/linux/packaging/*`), CLI launchers (`resources/darwin/bin/orca`, `resources/linux/bin/orca-ide`, `native/windows-cli-launcher/src/main.rs`, `src/cli/runtime/profile/metadata.ts`), macOS helpers/dev bundles, updater feeds (`src/shared/updater/release-channel.ts`, `src/main/updater/**`), and startup/daemon/serve/protocol/uninstall isolation modules. Fork-specific docs originally lived under `docs/personal/`; [2026-12-22-dsh-osc-doc-consolidation-and-unslop.md](../process/2026-12-22-dsh-osc-doc-consolidation-and-unslop.md) later consolidated active docs into canonical `docs/` and archived upstream docs under `docs/archive/upstream/`.

## Alternatives considered

- **Develop directly on `main`:** Rejected because `main` can no longer fast-forward from `upstream/main`, forcing force-pushes or noisy merge commits on every upstream sync.
- **Keep upstream `com.stablyai.orca` and `Orca` productName:** Rejected because installing the custom build beside upstream `Orca.app` collides on `/Applications/Orca.app`, `userData`, launchd terminal daemon labels, macOS compile caches, and auto-update feeds (which would silently overwrite the fork with upstream Orca).
- **Separate build-time `--config electron-builder.personal.config.cjs` only:** Rejected because every feature branch cut from `personal` is expected to package as `Orca Personal` by default via standard `pnpm build:*` scripts, and runtime identity (`userData`, AUMID, launchd labels, updater feed) must stay aligned with the packaged bundle.

## Consequences

- Upstream `Orca.app` and `Orca Personal.app` coexist side by side on the same machine with isolated `userData`, caches, URL schemes, and launchd jobs.
- Upstream merges touch a narrow, explicit set of identity files; any conflict resolves directly from `personal-brand.json`.
- Fork builds never auto-update from `stablyai/orca`; updates target `hewenyu/orca` releases only.
- Existing upstream identity tests that assert exact bundle IDs or installer artifact names are updated to assert `personal-brand.json` values.
