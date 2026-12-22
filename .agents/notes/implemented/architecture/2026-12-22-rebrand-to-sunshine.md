# Agent Note: Rebrand fork identity from Orca Personal to Sunshine while retaining hewenyu/orca repo and personal branch

Status: implemented

## Problem

The temporary fork name `Orca Personal` (`com.hewenyu.orca.personal`, `orca-personal`, `orca-dev-personal`) still overlapped visually with upstream `Orca` across macOS Login Items (`Orca Agents.app`), System Settings (`Orca Computer Use.app`), menu bar (`Orca Menu Bar.app`), desktop UI strings, and 11 locale catalogs (`en.json` / `zh.json` still contained ~2,000 user-facing `Orca` strings). Keeping the provisional name also created cognitive friction with the user's side-by-side upstream `Orca.app` installation.

## Decision

Rebrand the product globally to **Sunshine** while keeping the GitHub repository (`hewenyu/orca`), integration branch (`personal`), internal env vars (`ORCA_*`), shared hook directory (`~/.orca/`), and upstream `git cherry-pick` sync model unchanged:

- **Single source of truth ([`personal-brand.json`](../../../../src/shared/app-lifecycle/identity/personal-brand.json)):** `productName: "Sunshine"`, `appId: "com.hewenyu.sunshine"`, `protocolScheme: "sunshine"`, `cliCommandName: "sunshine"`, `devCliCommandName: "sunshine-dev"`, `userDataDirName: "sunshine"`, `devUserDataDirName: "sunshine-dev"`, `worktreeDevProfilesDirName: "sunshine-dev-wt"`, `windowsExecutableName: "Sunshine"`, `linuxPackageName: "sunshine"`, and `sunshine-macos-${arch}.{dmg,mac.zip}` release artifacts.
- **macOS nested helpers:** Atomically rename all three nested `.app` bundles (`Sunshine Computer Use.app`, `Sunshine Menu Bar.app`, `Sunshine Agents.app`) across packaging, Swift Computer Use trust checks (`TrustedOrcaApplication.swift`), daemon entrypoints, CLI launcher, and verification scripts so macOS TCC, Login Items, and Activity Monitor show `Sunshine` consistently.
- **UI, i18n, skills, and docs:** Replace all `Orca Personal` and user-facing `Orca` product copy across renderer components, Electron menus/dialogs/notifications, all 11 locale catalogs (`src/renderer/src/i18n/locales/*.json`), localization repair policy (`config/scripts/locale-catalog/`), bundled skill guides/stubs (regenerating `bundled-skill-guides.ts`, `skills/*/SKILL.md`, and add-only `resources/skills/released-digests.json`), plugin manifest schema/docs, and active docs.
- **Permanent leak gate ([`verify-personal-brand-isolation.mjs`](../../../../scripts/governance/verify-personal-brand-isolation.mjs)):** Add the `stale-orca-personal-brand` rule covering source, native helpers, packaging, NSIS hooks, and `.kiln/workflows/release.yml` so legacy `Orca Personal` / `orca-personal` / `com.hewenyu.orca.personal` identifiers cannot silently return.

## Alternatives considered

- **Change only `productName` in `personal-brand.json` and leave `com.hewenyu.orca.personal`, `orca-personal`, and `en.json` untouched:** Rejected because macOS TCC prompts, System Settings, CLI commands, and 2,000+ localized UI strings would continue displaying `Orca` or `Orca Personal`, defeating the purpose of a distinct brand.
- **Rename internal TypeScript identifiers, `ORCA_*` environment variables, `@orca/*` packages, and `.orca/` repo configs to `SUNSHINE_*`:** Rejected because renaming internal technical symbols breaks upstream `git cherry-pick` cleanly, fragments existing `.orca/orchestration.json` repo configs, and collides with external harness hooks expecting `ORCA_*` environment contracts without improving user-facing clarity.
- **Rename the GitHub repository from `hewenyu/orca`:** Rejected because the Kiln CI integration, existing `v0.1.0` tag history, and auto-updater feed are already wired to `hewenyu/orca`.

## Consequences

- `Sunshine.app` (`com.hewenyu.sunshine`) coexists cleanly alongside upstream `Orca.app` (`com.stablyai.orca`) with shorter dev profile paths (`sunshine-dev`, `sunshine-dev-wt`, easing macOS's 104-byte Unix socket limit).
- Users upgrading from local `Orca Personal` trial builds start with a fresh `sunshine` `userData` directory (or can copy/seed settings from `orca-personal` if desired).
- Any future upstream `git cherry-pick` that reintroduces `com.stablyai.orca` or `Orca Personal` is caught immediately by `npm run check:governance`.
