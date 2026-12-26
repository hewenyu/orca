# Sunshine Development Environment

Setup, build, and verification commands for the C++20 + NSH v0.6.1 repository.

## Prerequisites

- **Build toolchain:** CMake `>= 3.20`, Ninja, and a C++20 compiler (`g++` 13+ on Linux, `clang++` 18+ or Xcode Clang on macOS `arm64`). Optional cross-compilation: `g++-aarch64-linux-gnu` for Linux `arm64`.
- **Scripting & checks:** Node.js `22+` and `pnpm` (pinned in [`package.json`](../package.json)) for `v2/scripts/` verification drivers, asset staging, and `scripts/governance/`.
- **NSH v0.6.1:** Either on `PATH` or fetched automatically by `v2/scripts/ci.mjs`.
- **Linux desktop deps:** GTK 4, WebKitGTK 6, `xvfb-run`, `xauth`, and ImageMagick (`import`).

```bash
# Ubuntu 24.04+ / Debian 13+
sudo apt-get update && sudo apt-get install -y cmake ninja-build g++ pkg-config \
  libwebkitgtk-6.0-4 libzstd-dev xvfb xauth imagemagick
```

No Rust/Cargo, Bun, or Electron installation is required.

## Install & Build C++20 Core

```bash
pnpm install --frozen-lockfile --ignore-scripts
cmake -B cpp/build -S cpp -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build cpp/build -j$(nproc)
ctest --test-dir cpp/build --output-on-failure
```

Secondary toolchains:

```bash
# Clang check
cmake -B cpp/build-clang -S cpp -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_COMPILER=clang++
cmake --build cpp/build-clang -j$(nproc) && ctest --test-dir cpp/build-clang --output-on-failure

# Linux ARM64 cross-compile
cmake -B cpp/build-arm64 -S cpp -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_SYSTEM_NAME=Linux -DCMAKE_SYSTEM_PROCESSOR=aarch64 \
  -DCMAKE_C_COMPILER=aarch64-linux-gnu-gcc -DCMAKE_CXX_COMPILER=aarch64-linux-gnu-g++
cmake --build cpp/build-arm64 -j$(nproc)
```

Outputs under `cpp/build/`: `Sunshine`, `sunshined` (plus `sunshine-headless-daemon` symlink), `sunshine`, `sunshine-keep-awake`, and `sunshine_cpp_tests`.

## Local Verification Matrix

Always export `ORCA_BACKGROUND_LAUNCH=1` so tests never steal desktop focus:

```bash
export ORCA_BACKGROUND_LAUNCH=1

# Protocol-faithful mock CLI harnesses (agy, codex, claude) + two-layer guard
pnpm run verify:harnesses

# Live daemon, Explorer, AI Vault, session, binary PTY multiplex, daemon restart
pnpm run verify:local
pnpm exec tsx v2/scripts/verify-local.mjs --lan
pnpm exec tsx v2/scripts/verify-local.mjs --gtk

# Native GTK split workspace + daemon kill + live PTY recovery
pnpm run verify:reconnect

# Full NSH check + Linux package + isolated install + screenshot + manifest signing
xvfb-run -a -s '-screen 0 1600x1000x24' node v2/scripts/ci.mjs linux

# Docs, notes, links, ownership, and brand isolation gates
pnpm run check:governance
```

Screenshots land in `out/nsh-linux/` (`sunshine-connected.png`, `sunshine-reconnected.png`, `packaged.png`).

## Launch Locally

```bash
node v2/scripts/stage-locales.mjs
v2/bin/sunshine
```

`v2/bin/` wrappers automatically resolve binaries from `cpp/build/` (falling back to `cpp/build-clang/`).

## Dev Profiles

Default profile directory is `~/.sunshine`. Override with `SUNSHINE_USER_DATA` / `SUNSHINE_USER_DATA_PATH` (fallback `ORCA_USER_DATA` / `ORCA_USER_DATA_PATH`). All test scripts allocate isolated `/tmp/sunshine-live-*` homes and cleanly shut down temporary `--pty-host` processes on exit.
