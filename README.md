# Sunshine

> A local-first, two-layer dictator multi-agent desktop IDE powered by a unified POSIX C++20 core and NSH v0.6.1 native UI.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-macOS%20arm64%20%7C%20Linux%20x86__64%20%26%20arm64-lightgrey)](#build--packaging)

**Sunshine** (`hewenyu/orca`, default branch `personal`) pairs a native NSH v0.6.1 outer UI (`v2/desktop`, `v2/mobile`) with a C++20 client, daemon, persistent PTY host, and CLI (`cpp/`). There is zero bundled Node.js runtime or Electron shell. Credentials, model routing, and MCP servers remain inside each local agent harness (`agy`, `claude`, `codex`).

---

## Why Sunshine

Multi-agent sessions often degrade through recursive delegation, unstructured peer chat, and opaque shell state. Sunshine enforces a narrow shell contract:

```text
                        ┌────────────────────────────────────┐
                        │   Human Developer (Single Entry)   │
                        └─────────────────┬──────────────────┘
                                          │
                                          ▼
                        ┌────────────────────────────────────┐
                        │    Layer 1 · Sole Leader Slot      │
                        │  Plans · Dispatches · Reviews      │
                        └──────┬──────────┬──────────┬───────┘
                               │          │          │
                    ┌──────────▼──┐  ┌────▼──────┐  ┌▼──────────┐
                    │  Layer 2    │  │  Layer 2  │  │  Layer 2  │
                    │  Worker A   │  │  Worker B │  │  Worker C │
                    │ (isolated)  │  │ (isolated)│  │ (isolated)│
                    └─────────────┘  └───────────┘  └───────────┘
                     No L3 spawning · No peer chat · Native subagents OK
```

- **Strict two-layer topology:** Layer 1 holds one Leader; Layer 2 holds frontline workers spawned directly by that Leader. Workers report only to their owning Leader and cannot spawn Sunshine Layer 3 workers, create/switch runs, or message siblings. Harness-native internal subagents remain allowed inside a single Layer 2 task.
- **Three first-class harnesses:** `antigravity` (`agy`), `claude` (Claude Code), and `codex` (Codex).
- **Agent Slots & roster config:** Read/write repo-local `.sunshine/orchestration.json` (schema v2) with read-only fallback to `.orca/orchestration.json` (v1/v2). Saving edits while workers run queues hot reload until the active wave drains.
- **Native C++20 core (`cpp/`):** `Sunshine` (launcher), `sunshined` (headless daemon + detached `--pty-host`), `sunshine` (CLI), and `sunshine-keep-awake` (sleep inhibitor) with vendored `sqlite3`, `tweetnacl`, `zstd`, and `nlohmann/json`.
- **Local-first & isolated:** Default profile `~/.sunshine`, `sunshine://` deep-links, `sunshine-mobile-e2ee` mobile E2EE v2 pairing, and zero cloud sign-in, embedded browser, remote SSH hosts, or OS Keychain prompts.

---

## Supported Harnesses

| Harness         | CLI / ID              | Role Flexibility | Credentials & MCP              |
| --------------- | --------------------- | ---------------- | ------------------------------ |
| **Antigravity** | `agy` (`antigravity`) | Leader or Worker | Managed locally by `agy`       |
| **Claude Code** | `claude`              | Leader or Worker | Managed locally in `~/.claude` |
| **Codex**       | `codex`               | Leader or Worker | Managed locally in `~/.codex`  |

---

## Quick Start

### Prerequisites

- **CMake >= 3.20**, **Ninja**, and a **C++20 compiler** (GCC 13+ / Clang 18+ / Xcode Clang)
- **NSH v0.6.1** (fetched automatically by `v2/scripts/ci.mjs`, or placed on `PATH`)
- **Node.js 22+** and **pnpm** (only for `v2/scripts/` verification drivers, asset staging, and governance checks)
- **Linux:** GTK 4, WebKitGTK 6, `xvfb-run`, and ImageMagick (`import`)

### Build & Verify

```bash
pnpm install --frozen-lockfile --ignore-scripts
cmake -B cpp/build -S cpp -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build cpp/build -j$(nproc)
ctest --test-dir cpp/build --output-on-failure

ORCA_BACKGROUND_LAUNCH=1 pnpm run verify:harnesses
ORCA_BACKGROUND_LAUNCH=1 pnpm run verify:local
ORCA_BACKGROUND_LAUNCH=1 pnpm run check:governance
```

---

## Build & Packaging

Official targets are **macOS `arm64`** (`darwin/arm64`) and **Linux `x86_64` / `arm64`**:

```bash
ORCA_BACKGROUND_LAUNCH=1 xvfb-run -a -s '-screen 0 1600x1000x24' node v2/scripts/ci.mjs linux
node --import tsx v2/scripts/release-macos.mjs --adhoc   # on macOS arm64
```

Signed macOS `arm64` releases (`sunshine-macos-arm64.dmg` and `sunshine-macos-arm64-mac.zip`) are built via Kiln CI ([`.kiln/workflows/release.yml`](.kiln/workflows/release.yml)) on `v*` tags. See [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md) for identity isolation and selective upstream sync.

---

## Documentation

| Document                                                                   | Contents                                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`docs/architecture.md`](docs/architecture.md)                             | C++20 + NSH architecture, two-layer threat model, disabled surfaces, Agent Slots           |
| [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md)                 | `personal-brand.json` identity table, CLI contract, Kiln CI & macOS signing, upstream sync |
| [`docs/development.md`](docs/development.md)                               | Prerequisites, C++20 / NSH dev workflow, verification scripts                              |
| [`docs/reference/nsh-distribution.md`](docs/reference/nsh-distribution.md) | Packaging, Linux/Android/iOS builds, mobile pairing, signed update manifests               |
| [`AGENTS.md`](AGENTS.md)                                                   | Standing orders for agent sessions                                                         |
| [`.agents/notes/`](.agents/notes/README.md)                                | Design rationale and rejected alternatives                                                 |

---

## Lineage

Sunshine derives its upstream design concepts from an earlier desktop IDE fork; see [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md) for branch and cherry-pick sync policy.
