# Agent Note: Switch Kiln v* Tag macOS DMG Releases from Electron to NSH Native

Status: implemented

## Problem

After merging the NSH v2 native rewrite (`0.2.0`) into `personal`, `.kiln/workflows/release.yml` (`v*` tag trigger) and `.kiln/workflows/ci.yml` still built the ~201 MB Electron app via `electron-builder`, while NSH packaging had two macOS blockers (`Queue.tsx`/`queue.ts` and `Agents.tsx`/`agents.ts` case-insensitive APFS collisions, plus non-code assets placed under `Contents/MacOS/` failing `codesign --deep`), copied an unused 19 MB `agent-browser-darwin-arm64` binary into `Sunshine.app`, and lacked inside-out `Developer ID Application` signing, notarization, stapling, and `.dmg` generation.

## Decision

Switch `.kiln/workflows/release.yml` and `.kiln/workflows/ci.yml` to build and package the native NSH v2 app (`0.2.0`), superseding the Electron packaging steps in [2026-12-22-kiln-ci-and-macos-release-migration.md](2026-12-22-kiln-ci-and-macos-release-migration.md) while retaining its `macos-release` signing and notarization contract:

- **macOS `.app` bundle layout & APFS compatibility:** Rename `Queue.tsx` to `QueueSection.tsx` and `Agents.tsx` to `AgentsPage.tsx`, restore shared mobile glyphs in `v2/scripts/desktop-assets.mjs`, move `out/`, `v2/`, and license assets under `Contents/Resources/` on macOS (`v2/scripts/package-desktop.mjs`, `v2/launcher/src/main.rs`), and omit `agent-browser-*` from `Contents/Resources/out/orcad`.
- **Inside-out Developer ID signing, notarization & DMG packaging (`v2/scripts/release-macos.mjs`):** Sign all nested Mach-O binaries inside `Sunshine.app` deepest-first with `Developer ID Application` and Hardened Runtime (`--options runtime --timestamp`), applying `resources/build/entitlements.mac.plist` to `sunshine-ui`, bundled `bin/node` (removing upstream `com.apple.security.get-task-allow`), and outer `Sunshine.app`. Notarize and staple `Sunshine.app`, verify `spctl`, create `sunshine-macos-arm64.dmg` (with `/Applications` symlink via `hdiutil`) and `sunshine-macos-arm64-mac.zip`, sign/notarize/staple the DMG, and publish both assets (`~87 MB` DMG vs `201 MB` in `v0.1.9`) to `hewenyu/orca`.

## Alternatives considered

1. **Keep `.kiln/workflows/release.yml` on `electron-builder` and run NSH only via manual `workflow_dispatch`:** Leaves `v*` GitHub Releases shipping the 201 MB Electron build instead of the native NSH app requested by the owner.
2. **Rely on `codesign --deep` for Developer ID release signing without re-signing `bin/node` entitlements:** Leaves upstream Node's `com.apple.security.get-task-allow` entitlement intact, causing Apple `notarytool` to reject the bundle.
3. **Notarize only the outer `.dmg` without notarizing and stapling `Sunshine.app` first:** Leaves `Sunshine.app` inside `sunshine-macos-arm64-mac.zip` (and offline DMG extractions) without a stapled ticket on the app bundle itself.

## Consequences

- Pushing `v0.2.0` (and subsequent `v*` tags matching `package.json`, `v2/desktop/nsh.json`, and `v2/mobile/nsh.json`) automatically builds, signs, notarizes, staples, Gatekeeper-verifies, and publishes the <90 MB native NSH `sunshine-macos-arm64.dmg` and `sunshine-macos-arm64-mac.zip` on Kiln.
- Local and CI builds (`node --import tsx v2/scripts/release-macos.mjs --adhoc`) exercise the exact same Mach-O discovery, entitlement replacement, and `hdiutil` DMG pipeline without requiring Developer ID certificates.
