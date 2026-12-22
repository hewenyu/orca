# Agent Note: Migrate CI and macOS Release Pipeline to Kiln CI

Status: implemented
Date: 2026-12-22
Area: process

## Problem

Upstream `.github/workflows/release-mac-build.yml` targets `stablyai/orca`, requires legacy `CSC_LINK`/`APPLE_APP_SPECIFIC_PASSWORD` secrets, and hardcodes `Orca.app` and `Orca-<ver>-arm64-mac.zip` artifact names. In addition, `config/electron-builder.config.cjs` and `build-computer-macos.mjs` ignored `CSC_KEYCHAIN`, omitted `--keychain` on nested helper `codesign` calls, did not sign or notarize the DMG itself, and could silently fall back to ad-hoc signing in `build-computer-macos.mjs`.

## Decision

Add self-hosted Kiln CI workflows under `.kiln/workflows/{ci,release}.yml` with locked runtimes in `.kiln/runtimes.lock`, and adapt macOS release signing and verification scripts while retaining backward compatibility with upstream `CSC_LINK`/`APPLE_ID` builds:

- **Shared macOS signing helper (`config/scripts/desktop-distribution/macos/macos-signing-identity.cjs`):** Resolves `CSC_KEYCHAIN` / `packager.codeSigningInfo`, passes `--keychain` to `codesign`, enforces `Developer ID Application` matching `APPLE_TEAM_ID` on `ORCA_MAC_RELEASE=1`, and forbids ad-hoc fallback during releases while keeping local dev signing isolated.
- **Environment validation (`verify-macos-release-env.mjs`):** Accepts Kiln's `CSC_KEYCHAIN` + `APPLE_KEYCHAIN_PROFILE` + `APPLE_TEAM_ID` mode (and guards against exporting `APPLE_ID` without `APPLE_APP_SPECIFIC_PASSWORD`, which `electron-builder` prioritizes over keychain profiles) alongside legacy `CSC_LINK` + `APPLE_ID` and API-key modes.
- **Deterministic arm64 auto-updater assets:** Added `macZipArtifactName: "orca-personal-macos-${arch}-mac.${ext}"` to `personal-brand.json` (no spaces, retains `arm64` for `MacUpdater`), enabled `dmg.sign = isMacRelease`, and added `finalize-mac-release-artifacts.mjs` to notarize/staple the DMG, regenerate its `.blockmap` via `app-builder-lib`, stamp `minimumSystemVersion`, and verify `codesign`, `stapler`, `spctl`, and exact sizes/SHA-512 digests against `latest-mac.yml` before Kiln Server publishes all 5 assets with `archive: none` to `hewenyu/orca`.
- **Root guard & packaging isolation:** Added `.kiln` to `REVIEWED_ROOT_ENTRIES` in `.github/scripts/check-root-directory-entries.mjs` and excluded `.kiln` from `electron-builder` `app.asar` files.

## Alternatives considered

1. **Rewrite upstream `.github/workflows/release-mac-build.yml` in place for GitHub Actions:** Increases merge friction when cherry-picking upstream fixes and does not use the self-hosted Kiln Mac runner and account-level `macos-release` signing environment.
2. **Use default `electron-builder` zip naming (`Orca Personal-<version>-arm64-mac.zip`):** Contains spaces and embeds `package.json` version in a form that conflicts with Kiln's static `release.assets[].name` + `archive: none` upload mapping.
3. **Skip DMG notarization/stapling and rely only on stapling `Orca Personal.app`:** Leaves the distributed `.dmg` without a stapled ticket, failing `xcrun stapler validate` and `spctl` on the DMG itself.

## Consequences

- `personal` pushes and PRs run CI on Kiln without developer certificates.
- Pushing a `vX.Y.Z` tag triggers signed, notarized, stapled, and Gatekeeper-verified `darwin/arm64` DMG/ZIP/blockmap/`latest-mac.yml` publishing to `hewenyu/orca` via Kiln Server.
- Local development builds (`pnpm build:mac`) remain strictly separated from cloud release credentials.
