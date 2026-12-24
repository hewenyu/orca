# Agent Note: Restore Mobile Remote Pairing While Keeping Remote Hosts Disabled

Status: implemented
Date: 2026-12-24
Area: architecture

## Problem

Sunshine originally bundled mobile phone pairing under the single `remotePairingAndDispatch: false` Phase 1 flag alongside SSH remote hosts, desktop-to-desktop runtime links, cross-machine `--on <server>` Layer 2 dispatch, and Mobile Emulator. Disabling the entire flag prevented using Sunshine Mobile on a phone to monitor and control the local macOS desktop while away from the keyboard, even though local phone pairing does not require SSH hosts, Orca Cloud accounts, or cross-machine orchestration.

## Decision

Split local **Mobile Remote Pairing & Control** (`PERSONAL_PHASE1_SURFACES.mobileRemoteControl = true`) from **Cross-Machine Remote Pairing & Dispatch** (`PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch = false`) across policy, main process, RPC, renderer UI, CLI, and packaging:

1. **Policy & Settings ([`phase1-surface-policy.ts`](../../../../src/shared/personal/phase1-surface-policy.ts)):** Add `mobileRemoteControl: true` and remove `'mobile'` from `STRIPPED_SETTINGS_SECTION_IDS`, while keeping `'servers'`, `'ssh'`, and `'mobile-emulator'` stripped.
2. **Main Process, IPC & RPC:**
   - Enable runtime WebSocket transport and `startDesktopPushService` under `mobileRemoteControl || remotePairingAndDispatch` while keeping `startMainProcessRelayService` gated on `remotePairingAndDispatch`.
   - Re-enable lazy mobile IPC handlers under `mobileRemoteControl`, while keeping desktop-to-desktop runtime access link channels (`mobile:getRuntimePairingUrl`, `mobile:listRuntimeAccessGrants`, `mobile:revokeRuntimeAccess`) returning disabled/empty when `!remotePairingAndDispatch`.
   - Split `assertMobilePairingEnabled()` from `assertRemotePairingEnabled()` in [`pairing.ts`](../../../../src/main/runtime/rpc/methods/pairing/pairing.ts): allow `pairing.createOffer` only for `scope === 'mobile'` plus device management, endpoints, key registration, and ticket exchange under `mobileRemoteControl`; keep `host.*`, delegated mobile sync/offers, and `pairing.pairedDesktop.*` gated on `remotePairingAndDispatch`.
   - Enable `mobile-web-bundle`, `mobile-project-sections` (skipping `mobileRelayHosts?.projectCatalogs` when `!remotePairingAndDispatch`), `mobile-relay-hosts` (returning empty hosts/null worktrees when `!remotePairingAndDispatch`), and local-only `desktop.openMobilePairing` (refusing non-local `environmentId`).
   - Gate `showAutomationsButton` on `automations` and `showMobileButton` on `mobileRemoteControl` in [`register-app-menu.ts`](../../../../src/main/menu/register-app-menu.ts).
3. **Renderer UI & CLI (`pair`):**
   - Switch mobile sidebar/app-rail/settings visibility, `<MobilePage />`, `AgentListVerdictPublisher`, and mobile pairing IPC notification bridges to `mobileRemoteControl`.
   - Allow `sunshine pair` in CLI discovery and gating when `mobileRemoteControl` is enabled, while requiring `--mobile` on bare `pair` and refusing non-local `target-host` on `pair mobile` when `!remotePairingAndDispatch`.
4. **Packaging & Kiln Release:**
   - Restore `pnpm run build:mobile-web` in `package.json` `build:release`, unpack and manifest-verify `out/mobile-web/**` in [`electron-builder.config.cjs`](../../../../config/electron-builder.config.cjs), and install `mobile/` dependencies (`pnpm -C mobile install --frozen-lockfile`) in [`.kiln/workflows/release.yml`](../../../../.kiln/workflows/release.yml).

## Alternatives considered

- **Flip `remotePairingAndDispatch` to `true` globally:** Rejected because it would re-expose physically deleted SSH/managed-server surfaces, cross-machine `--on <server>` dispatch, desktop-to-desktop runtime links, and `serve`/`host`/`environment` CLI commands that violate Sunshine's local-only two-layer boundary.
- **Keep mobile disabled and rely on third-party screen sharing:** Rejected because Sunshine Mobile provides native worktree/agent status, push notifications, and mobile-optimized terminal/chat controls over encrypted local WebSocket RPC without bringing back Orca Cloud or SSH infrastructure.
- **Serve the mobile client without bundling `out/mobile-web`:** Rejected because the phone app fetches its version-matched web bundle over authenticated RPC (`mobileWebBundle.*`); omitting `out/mobile-web` from `build:release` and `asarUnpack` breaks packaged phone sessions.

## Consequences

- Local macOS Sunshine builds can pair with Sunshine Mobile over LAN/local WebSocket, serve the verified `out/mobile-web` bundle, publish agent verdicts, and manage paired mobile devices from `Settings → Mobile` or `sunshine pair --mobile` / `pair devices` / `pair revoke`.
- SSH / Remote Hosts (`servers`, `ssh`), Mobile Emulator (`mobile-emulator`), Orca Cloud Account, desktop-to-desktop runtime links, and cross-machine `--on <server>` dispatch remain disabled and refused with `phase1_surface_disabled`.
- Release builds (`pnpm run build:release` and Kiln `release.yml`) now require `mobile/` dependencies installed and produce a verified `out/mobile-web` bundle inside `app.asar.unpacked`.
