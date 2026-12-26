# Sunshine Development Environment

Setup, build, and verification commands for the C++20 + NSH v0.6.1 repository.

## Prerequisites

- **Build toolchain:** CMake `>= 3.20`, Ninja, and a C++20 compiler (`g++` 13+ on Linux, `clang++` 18+ or Xcode Clang on macOS `arm64`). Optional cross-compilation: `g++-aarch64-linux-gnu` for Linux `arm64`.
- **Scripting & checks:** Node.js `24` and `pnpm` (pinned in [`package.json`](../package.json)) for `v2/scripts/` verification drivers, asset staging, and `scripts/governance/`.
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

# Deterministic CLI doubles, desktop chat contracts and worker permissions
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

## Test the installed agent CLIs

Put the CLIs on `PATH`. `pnpm run verify:agent-errors` tests cancellation and HTTP rejection with the installed clients and a temporary loopback server. Pass `claude`, `codex` or `agy` to select one. No model or account is needed.

For conversations, start a local inference server on loopback. It must support the Responses API for Codex, the Messages API for Claude Code, or Chat Completions for agy. Use a model with room for the CLI system prompt and tool definitions. A context window of 32,768 tokens works for these checks.

```bash
export ORCA_BACKGROUND_LAUNCH=1
export SUNSHINE_TEST_LLM_PORT=8080
export SUNSHINE_TEST_LLM_MODEL=your-local-model
pnpm run verify:agent-live codex --terminal
pnpm run verify:agent-live claude
pnpm run verify:agent-live agy
```

Add `--terminal` on Linux to open a copy of the saved Codex conversation and check the terminal stream after resizing. Set `SUNSHINE_TEST_LLM_KEY` if your local server requires a key. Each command uses a temporary home and the C++ daemon. The Codex test disables automatic startup of its shared background server in that temporary home. It checks the reply against `SUN_READY`, then compares the receipt, saved history and desktop state. Omit the agent name to test all three. The script rejects the repository's CLI doubles. It can answer a matching local model picker and cancels unexpected requests for permission.

With Node.js 22.13 or later, append `--restart` to send a second prompt after restarting Sunshine. This also checks that the saved CLI session ID is unchanged and both turns survive in history. Use `--checkpoints` to include that restart, fork at the first reply, rewind the parent and send another prompt on each branch. Conversation rewind leaves the files alone.

Run `pnpm run verify:agent-live --catalog-only` to list and refresh models from all three installed CLIs. This verifies that settings and an empty chat share a workspace listing without sending a prompt. Pass a CLI name to check one.

Use `--read-file` with a tool-capable local model to test a real file read. The script creates a temporary file with a random value, asks the CLI to read it and requires a completed tool event and the matching value in the answer. By default the test grants no extra permissions.

If Codex asks before reading the file, use `pnpm run verify:agent-live codex --read-file --allow-probe-read`. This opts into one approval for the exact local `cat sunshine-probe.txt` command in the temporary workspace. The test checks the provider's command, read action and file path. It never approves session-wide access or a policy change.

On Linux, run the GTK checks with `node --import tsx v2/scripts/verify-workbench.mjs --chat` for the signed-out scenarios or `node --import tsx v2/scripts/verify-workbench.mjs --local-model codex` for inference, branching and terminal continuation. Replace `codex` with `claude` or `antigravity` for the other reply checks. These scripts launch their own virtual displays.

To check idle hibernation on Linux with the same local model settings, run `node --import tsx v2/scripts/verify-workbench.mjs --hibernate`. The test waits for the idle interval, switches back to the sleeping pane and requires a new PTY process to answer in the original Codex session.

## Launch Locally

```bash
node v2/scripts/stage-locales.mjs
v2/bin/sunshine
```

`v2/bin/` wrappers automatically resolve binaries from `cpp/build/` (falling back to `cpp/build-clang/`).

## Dev Profiles

Default profile directory is `~/.sunshine`. Override with `SUNSHINE_USER_DATA` / `SUNSHINE_USER_DATA_PATH` (fallback `ORCA_USER_DATA` / `ORCA_USER_DATA_PATH`). All test scripts allocate isolated `/tmp/sunshine-live-*` homes and cleanly shut down temporary `--pty-host` processes on exit.

### Browse a Node chat archive

Close the Node app. Keep a backup. Copy only a checkpointed `agent-session-domain.db` into a separate Sunshine profile. A nonempty WAL or rollback journal prevents archive reading. Open Agent Session History and select All. For local Claude, Codex and agy chats, copy the opening message or prepare a handoff. The archive stays read-only. The current app cannot resume or delete these rows. Its previews and optional search index live in the separate profile.
