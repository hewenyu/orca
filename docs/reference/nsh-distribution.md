# Build and verify Sunshine with NSH

Use the [development prerequisites](../development.md#prerequisites), including both pnpm workspaces. Run the commands from the checkout root. Keep development profiles separate from any machine used to sign releases.

## Build on Linux

Install Rust stable with Cargo, Git, curl, tar, GTK 4, WebKitGTK 6, Xvfb, xauth and ImageMagick with the `import` command. Use a working Linux shell and the native build tools for the host CPU.

```sh
export ORCA_BACKGROUND_LAUNCH=1
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm run build:mobile-web
pnpm run build:orcad
node v2/scripts/ci.mjs linux
```

[The build driver](../../v2/scripts/ci.mjs) fetches the NSH 0.6.1 archive, verifies its SHA-256, stages translations and checks the desktop, phone and test TSX entries. It builds the native launcher and bundles the pinned Node executable, server, CLI and mobile web fallback. On Linux it also extracts the archive to a path containing spaces and Unicode characters, tests the desktop with a temporary profile and exercises CLI registration, Git and a real PTY. Inspect `out/nsh-linux/packaged.png`. The signing test uses a disposable key.

For a local rebuild with NSH 0.6.1 on PATH, use `node --import tsx v2/scripts/package.mjs linux` followed by `node --import tsx v2/scripts/verify-package.mjs`. Set `NSH_RUNTIME` if the runtime lives outside the CLI distribution. Rebuild orcad after server changes or when switching hosts.

## Install and pair on Linux

Extract a single archive from `out/nsh-dist/` into its own writable directory. Keep the extracted tree together. Run `./Sunshine/Sunshine` to launch with a loopback server. Run `./Sunshine/register-linux` for a per-user application menu entry. Run it again after moving the directory.

Keep the runtime file in `~/.sunshine-v2` private. The desktop uses loopback. Mobile access starts off each time the desktop daemon starts.

1. In **Settings → Mobile**, choose a trusted Wi-Fi or Tailscale address reachable from your phone. Turn on **Allow mobile access over LAN** and generate a QR code. The separate mobile listener uses the selected address. **Enlarge QR code** opens a larger copy of the same code.
2. In the phone app, scan it or paste the pairing code. A pairing link also opens the confirmation screen. Compare the destination with your own computer before connecting. Keep codes and links out of logs, screenshots and issue reports.
3. Open the paired computer and choose a workspace. Verify terminal input on a disposable project. In **Changes**, select a line on the modified side to add a review comment. Open the same file and staging area in the desktop diff. Saved comments appear there automatically. A desktop comment starts as a tab draft. Choose **Done**, then **Save to workspace** on a modified line to share it. Reopen the phone diff to see that change.
4. To reconnect after quitting, use **Remember computers** and set a passphrase. Otherwise pairing lasts for the current process. A remembered phone locks after two minutes in the background. Unlock with the same passphrase. Unsent drafts survive a lock in memory and disappear when the app exits.
5. Revoke access on the desktop to invalidate the device. Forgetting a computer on the phone removes its local entry. Turn off LAN access to disconnect phones without revoking paired devices. To change networks, turn access off, select another address and turn it on again. If the address or port changes, pair again.

The optional `sunshine-headless-daemon --lan` launch mode binds all IPv4 interfaces and manages access at startup. Stop that foreground process to disable it.

## Check phone behavior on Linux

With NSH on PATH, use a private test network. These checks start local temporary servers that accept LAN connections. The phone negotiates encrypted mobile sessions with its own credentials.

```sh
export ORCA_BACKGROUND_LAUNCH=1 PATH="$PWD/v2/bin:$PATH"
node --import tsx v2/scripts/verify-workbench.mjs --phone
```

The `exchange` case verifies two-way comments with both windows open. The `review` case edits a file under a draft and submits a deletion after another client has changed the comment. For an individual check, append its name from [the companion suite](../../v2/scripts/live-companion.mjs). The `links` case uses NSH's headless host interface to deliver a scan result and exercise URL routing, lifecycle changes and device revocation. The GTK cases use a hidden desktop to generate a live pairing code and open NSH at phone width. Review the captures in `out/nsh-linux/`.

With the [local inference environment](../development.md#nsh-desktop-integration-linux) and the corresponding CLI on PATH, run the following separately. Use a model that supports tool calls. These checks depend on the model producing the requested response or tool call.

```sh
node --import tsx v2/scripts/verify-workbench.mjs --phone-agent codex
node --import tsx v2/scripts/verify-workbench.mjs --phone-agent handoff
node --import tsx v2/scripts/verify-workbench.mjs --phone-agent claude
node --import tsx v2/scripts/verify-workbench.mjs --phone-agent question
node --import tsx v2/scripts/verify-workbench.mjs --phone-agent worker
```

The handoff check verifies that a phone comment is presented for review in a desktop draft before sending it once to Codex. The question check expects a model that can ask two multiple choice questions together or in parallel. The worker check uses Claude Code's prompt hook in a temporary home to start one worker through the installed test CLI. It compares the phone denial with the worker's journal and verifies that the requested file was never written.

## Build on native runners

Pushing a `v*` tag triggers the signed macOS Apple Silicon (`darwin/arm64`) NSH DMG/ZIP release in [`.kiln/workflows/release.yml`](../../.kiln/workflows/release.yml) via [`v2/scripts/release-macos.mjs`](../../v2/scripts/release-macos.mjs). The multi-target [Kiln workflow](../../.kiln/workflows/nsh.yml) also supports manual dispatch across platforms. Provision the matching native runner for each job. Kiln installs the locked Node and pnpm versions on Darwin. Install the same versions from [the runtime lock](../../.kiln/runtimes.lock) on Linux and Windows runners. The native jobs use `node v2/scripts/ci.mjs TARGET`. Use `SUNSHINE_NSH_CACHE` for a persistent download cache. The build verifies cached files on use.

- **Desktop** — Build the mobile web fallback and orcad on that host first. The targets are `linux`, `macos` and `windows`. Install Cargo, curl and tar. On macOS select Xcode and verify the ad hoc signature before testing the app. On Windows use a Visual Studio developer shell with the Windows SDK, `rc.exe`, the MSVC Rust target and Windows tar with ZIP support.
- **Android** — Use `android` on Linux with JDK 21, Android SDK Platform 35, Build Tools 35.0.1, `zip` and `unzip`. Export `ANDROID_HOME`. The packager tests the QR reader against rotations, verifies APK alignment, signatures and asset entries. Install the development APK on a dedicated arm64 or x86_64 device with `adb install -r PATH_TO_APK`. Exercise camera permission denial, cancellation, scanning, paste, cold and warm pairing links, soft keyboard, app resume and revocation.
- **iOS** — Use `ios` on an Apple Silicon Mac with Xcode 26, Swift 6, both iPhone SDKs and the command line tools. This produces an arm64 simulator app and an unsigned device bundle. Unzip the simulator archive and use `xcrun simctl install booted PATH_TO_APP`. Test camera scanning on a supported physical device running iOS 16 or later. Check the paste fallback, local network permission, status bar, rotation, terminal accessory keys and cold and warm links.

For a signed device build, run `node --import tsx v2/scripts/package.mjs TARGET` directly with the release environment. Android requires `SUNSHINE_ANDROID_KEYSTORE`, `SUNSHINE_ANDROID_ALIAS`, `SUNSHINE_ANDROID_STORE_PASSWORD` and `SUNSHINE_ANDROID_KEY_PASSWORD` together. iOS requires `SUNSHINE_IOS_IDENTITY` and `SUNSHINE_IOS_PROFILE` matching the app and signing team. Keep keys and profiles outside the checkout. Development signatures do not qualify for distribution.

## Prepare a desktop update

Use a private signing host. Keep the [desktop](../../v2/desktop/nsh.json) and [mobile](../../v2/mobile/nsh.json) versions and build numbers in sync. Verify the platform icon set with `node v2/scripts/brand.mjs --check` using Inkscape and ImageMagick.

1. Generate a key pair once with `nsh keygen PATH_OUTSIDE_THE_CHECKOUT`. Back up the secret securely. Export the contents of the public file as `SUNSHINE_UPDATE_PUBLIC_KEY` to each desktop build. For a private feed set `SUNSHINE_UPDATE_URL` to its HTTPS manifest URL. The default feed uses the repository in [the brand configuration](../../src/shared/app-lifecycle/identity/personal-brand.json).
2. Run the package command directly on each desktop host. Complete platform signing and verification before generating the manifest. Keep the archive names produced by the packager. A build without a trusted key disables updates.
3. On the signing host set `SUNSHINE_UPDATE_SECRET_FILE` to the secret path. Optionally set `SUNSHINE_UPDATE_NOTES` to a UTF-8 Markdown file and provide `SUNSHINE_ANDROID_URL` and `SUNSHINE_IOS_URL`. Use HTTPS for mobile links. Run `node v2/scripts/update-manifest.mjs ARCHIVE...` with the final desktop archives for this version.
4. Check `latest.json` and `latest.json.sig` under `out/nsh-dist/` or `SUNSHINE_OUTPUT_DIR`. Verify an update on a disposable older installation that trusts the same key. Confirm the relaunch version, CLI and terminal. A release needs all intended archives, manifest and signature together in the feed. These commands leave publication to the release owner.
