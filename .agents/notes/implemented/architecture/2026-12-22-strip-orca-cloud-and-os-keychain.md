# Agent Note: Strip Orca Cloud Sign-In and Eliminate OS Keychain Prompts

Status: implemented
Date: 2026-12-22
Area: architecture

## Problem

When launching a locally built `Orca Personal.app`, macOS repeatedly prompted for Login Keychain access. Forensic inspection of `main.trace.ndjson`, startup code, and `RateLimitService` showed three distinct causes:

1. Packaged builds ran `scheduleSecretProtectionGapReport()` after first paint, which called `safeStorage.isEncryptionAvailable()` and accessed `"Orca Personal Safe Storage"` in macOS Login Keychain, and Chromium NetworkService (`Cookies`) touched OSCrypt without `--use-mock-keychain`.
2. `main-window-core-services.ts` still called `rateLimits.attach(window, ...)` even though `PERSONAL_PHASE1_SURFACES.aiProviderAccounts` is `false`, causing `RateLimitService` to spawn `/usr/bin/security` 1 second after startup and on every focus to read external keychains (`Claude Code-credentials`, `Cursor Safe Storage`, `cursor-access-token`, `gemini`).
3. Upstream Orca Cloud Account (`OrcaAccountService`, `OrcaServerSignIn`, `initializeTeamCapabilities`, `scheduleTeamPolicyRefresh`, `connectMainProcessConnectorCloud`, `orcaAccount.*` / `artifacts.*` / `skills.share` RPCs, `orca auth` / `orca artifacts` CLI, and App Rail / Settings sign-in UI) was still active even though Orca Personal is a strictly local single-user IDE whose workspace, session, and orchestration state lives in SQLite and `.orca/orchestration.json`.

## Decision

Add `orcaCloudAccount: false` and `osKeychainIntegration: false` to `PERSONAL_PHASE1_SURFACES` (`src/shared/personal/phase1-surface-policy.ts`) and strip `'orca-account'`, `'artifacts'`, `'shared-links'`, and `'share-skills'` from `STRIPPED_SETTINGS_SECTION_IDS`:

- **Zero Orca Cloud sign-in or cloud sharing:** Gate startup initialization (`initializeTeamCapabilities`, `createDesktopOrcaAccountService`, `installOrcaServerSignIn`, `installCloudSessionShutdownFlush`, `connectMainProcessConnectorCloud`, `orcad` cloud account/daily refresh), mark `getOrcaCloudAuthConfig()` unconfigured, refuse `orcaAccount.*` / `artifacts.*` / `skills.share` RPCs and `orca auth` / `orca artifacts` CLI commands with `phase1_surface_disabled`, and hide all cloud sign-in, managed sign-in gate, unexpected sign-out card, artifact publishing, and cloud skill sharing UI. Local profile listing/switching and local skill discovery/deletion remain intact.
- **Zero OS Keychain prompts:** Append `--use-mock-keychain` on macOS (and `--password-store=basic` on Linux when `--password-store` is not explicitly set) in `main-process-preflight.ts` before `app.ready`, skip `scheduleSecretProtectionGapReport()` in `main-process-ready-foundation.ts`, and gate both `rateLimits.attach()` and `RateLimitService.attach()`/`start()` on `PERSONAL_PHASE1_SURFACES.aiProviderAccounts` so `/usr/bin/security` is never spawned in the background.

## Alternatives considered

1. **Keep OS Keychain enabled and rely solely on Developer ID signing:** Eliminates repeat prompts across rebuilds, but still triggers initial Keychain prompts for `"Orca Personal Safe Storage"` and does not stop `RateLimitService` from prompting for external apps' keychains (`Claude Code`, `Cursor`) nor remove unwanted Orca Cloud features.
2. **Withhold `safeStorage` via `withholdSafeStorage()` without `--use-mock-keychain`:** Does not stop Chromium NetworkService (`Cookies`) from touching macOS Keychain and puts `ProtectedSecretPersistence` into degraded mode (`pendingEncryption` / forced whole-state saves), breaking local proxy settings persistence.
3. **Hard-delete all upstream `orca-profiles/cloud-*` directories:** Breaks clean `git cherry-pick` sync from `upstream/main` and creates massive merge conflicts across `src/main/`. Feature-gating at `PERSONAL_PHASE1_SURFACES` keeps sync friction low while leaving zero reachable runtime paths.

## Consequences

- Launching `Orca Personal.app` never prompts macOS Login Keychain or Linux secret services and never contacts `login.onorca.dev` or `relay.onorca.dev`.
- All local workspace, terminal, session, and `.orca/orchestration.json` state remains in local SQLite/JSON files.
- Re-enabling any cloud surface later requires flipping the corresponding flag in `PERSONAL_PHASE1_SURFACES` rather than restoring deleted subsystems.
