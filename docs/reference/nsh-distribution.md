# Build and verify Sunshine with NSH

Use the [development prerequisites](../development.md#prerequisites). Run commands from the checkout root. Keep development profiles separate from signing hosts.

## Build on Linux

Install CMake, Ninja, a C++20 compiler, Git, curl, tar, GTK 4, WebKitGTK 6, Xvfb, xauth, and ImageMagick (`import`).

```sh
export ORCA_BACKGROUND_LAUNCH=1
pnpm install --frozen-lockfile --ignore-scripts
cmake -B cpp/build -S cpp -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build cpp/build -j$(nproc)
ctest --test-dir cpp/build --output-on-failure
xvfb-run -a -s '-screen 0 1600x1000x24' node v2/scripts/ci.mjs linux
```

[The build driver](../../v2/scripts/ci.mjs) fetches NSH 0.6.1, verifies its SHA-256, stages translations, runs `nsh check` on `v2/{desktop,mobile,tests}`, packages the native launcher alongside the C++20 executables (`Sunshine`, `sunshined`, `sunshine-headless-daemon`, `sunshine`, `sunshine-keep-awake`) with zero bundled Node runtime, extracts into a Unicode/spaces path, verifies CLI installation, Git, Home project dir, and a real binary PTY, captures `out/nsh-linux/packaged.png`, and signs a test `latest.json.sig`.

For a local rebuild with NSH 0.6.1 on `PATH`, run `node --import tsx v2/scripts/package.mjs linux` followed by `node --import tsx v2/scripts/verify-package.mjs`. Set `NSH_RUNTIME` if the runtime lives outside the CLI distribution.

## Install and pair on Linux

Extract an archive from `out/nsh-dist/` into a writable directory. Run `./Sunshine/Sunshine` to launch with a loopback daemon. Run `./Sunshine/register-linux` for a per-user application menu entry.

Runtime metadata lives in `~/.sunshine/sunshine-runtime.json`. Mobile access starts off on each desktop daemon start:

1. In **Settings → Mobile**, pick a trusted LAN or Tailscale address, enable **Allow mobile access over LAN**, and generate a QR code.
2. Scan or paste the pairing code in the phone app (links use `sunshine://pair?code=...`; legacy `orca://pair?code=...` is also accepted).
3. Verify terminal input and diff review comments on a disposable project.
4. Revoke access on the desktop to invalidate a paired device.

The optional `sunshine-headless-daemon --lan` mode binds all IPv4 interfaces at startup.

## Build on native runners

Pushing a `v*` tag triggers the signed macOS Apple Silicon (`darwin/arm64`) DMG/ZIP release in [`.kiln/workflows/release.yml`](../../.kiln/workflows/release.yml) via [`v2/scripts/release-macos.mjs`](../../v2/scripts/release-macos.mjs). Manual dispatch lives in [`.kiln/workflows/nsh.yml`](../../.kiln/workflows/nsh.yml) for `linux-amd64`, `linux-arm64`, `android`, `macos`, and `ios`:

- **Desktop (`linux`, `macos`):** Builds C++20 binaries via CMake + Ninja (`-DCMAKE_OSX_ARCHITECTURES=arm64` on macOS) and embeds them in the NSH bundle.
- **Android:** Run `node v2/scripts/ci.mjs android` on Linux with JDK 21 and Android SDK Platform 35 / Build Tools 35.0.1 (`ANDROID_HOME`).
- **iOS:** Run `node v2/scripts/ci.mjs ios` on Apple Silicon macOS with Xcode 26 and Swift 6.

## Prepare a desktop update

Keep [`v2/desktop/nsh.json`](../../v2/desktop/nsh.json), [`v2/mobile/nsh.json`](../../v2/mobile/nsh.json), and [`package.json`](../../package.json) versions synchronized. The default feed uses the repository in [`v2/brand/personal-brand.json`](../../v2/brand/personal-brand.json).

1. Generate a signing key pair outside the checkout with `nsh keygen PATH`. Export the public key as `SUNSHINE_UPDATE_PUBLIC_KEY`.
2. Build and sign desktop archives on each target host (`darwin/arm64`, `linux/x86_64`, `linux/aarch64`).
3. On the signing host, set `SUNSHINE_UPDATE_SECRET_FILE` and run `node v2/scripts/update-manifest.mjs ARCHIVE...`.
4. Verify `latest.json` and `latest.json.sig` under `out/nsh-dist/`.
