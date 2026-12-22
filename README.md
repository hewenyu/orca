# Sunshine

> A local-first, two-layer dictator multi-agent desktop IDE built for long-lived software repositories.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey)](#build--packaging)
[![Upstream Base](https://img.shields.io/badge/Forked%20from-stablyai%2Forca%408b32a718cf-informational)](https://github.com/stablyai/orca/commit/8b32a718cf04d28a728e72bd70b4564dfdf5d295)

**Sunshine** (`hewenyu/orca`, default branch `personal`) is an independent, opinionated customization of [Orca](https://github.com/stablyai/orca). It focuses the desktop shell on visual multi-agent orchestration under a **strict two-layer dictator topology**, keeping credentials, model routing, and MCP servers inside each local agent harness rather than inside the IDE.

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
                        │    Layer 1 · Sole Dictator Slot    │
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

- **Strict two-layer dictator topology:** Layer 1 holds one Sole Dictator; Layer 2 holds frontline workers spawned directly by that dictator. Workers report only to their owning dictator and cannot spawn Sunshine Layer 3 workers, create/switch runs, or message siblings. Each harness may still use its own native internal subagents within a single Layer 2 task.
- **Three first-class harnesses:** [`antigravity` (`agy`)], `claude` (Claude Code), and `codex` (Codex). Model configuration, authentication, and MCP servers stay inside each local harness.
- **Agent Slots & multi-instance decoupling:** Define multiple named slots per harness with natural-language preference notes in `GlobalSettings.personalAgentSlots`. The same harness can concurrently back both the Layer 1 Dictator and independent Layer 2 Workers in isolated sessions and runtime states.
- **Create Mode & Dev Mode:** Author versioned team bindings and workflow batons in repo-local `.orca/orchestration.json` (`schemaVersion: 1`, monotonic `revision`). Edits saved while Dev Mode workers are running queue a hot reload that activates automatically once the current wave drains (`inFlightWorkerDispatchIds`).
- **Local-first & zero-friction:** No cloud sign-in, no cloud sharing, no remote pairing, no embedded browser, no provider account manager, no MCP manager, and no OS Keychain prompts. All state persists locally in SQLite and JSON.
- **Full side-by-side isolation:** Packaged as `Sunshine` (`com.hewenyu.sunshine`, `sunshine://`, `sunshine` / `sunshine-dev` CLI, `sunshine` / `sunshine-dev` `userData`, and `Sunshine {Computer Use,Menu Bar,Agents}.app` helpers) so it runs cleanly alongside upstream `Orca.app` with zero collisions.

---

## Supported Harnesses

| Harness | CLI / ID | Role Flexibility | Credentials & MCP |
| --- | --- | --- | --- |
| **Antigravity** | `agy` (`antigravity`) | Dictator or Worker (multi-slot, multi-instance) | Managed locally by `agy` |
| **Claude Code** | `claude` | Dictator or Worker (multi-slot, multi-instance) | Managed locally in `~/.claude` |
| **Codex** | `codex` | Dictator or Worker (multi-slot, multi-instance) | Managed locally in `~/.codex` |

---

## Quick Start

### Prerequisites

- **Node.js 24** (`>= 24.16.0`)
- **pnpm** (exact version pinned in [`package.json`](package.json))
- **Bun** (exact version pinned in [`config/.bun-version`](config/.bun-version))
- Platform C++ / Swift / Rust toolchains for native helpers — see [`docs/development.md`](docs/development.md)

### Run Locally

```bash
git clone -b personal https://github.com/hewenyu/orca.git sunshine
cd sunshine
pnpm install
pnpm dev
```

For headless agent or automation runs that should not steal desktop focus, pass `ORCA_BACKGROUND_LAUNCH=1 pnpm dev`.

### Common Checks

```bash
pnpm tc:node && pnpm tc:web && pnpm tc:cli   # Scoped typechecks (never raw tsc)
pnpm test <path-to-test> --maxWorkers=2      # Scoped unit test run
pnpm run check:governance                    # Doc budgets, notes, links, ownership, brand gate
pnpm check:changed                           # Pre-push changed-scope verification
```

---

## Build & Packaging

```bash
pnpm run build:mac      # Local macOS bundle (Sunshine.app, .dmg, .zip; isolated from cloud certs)
pnpm run build:win      # Windows installer (sunshine-windows-setup*.exe)
pnpm run build:linux    # Linux packages (sunshine-linux*.AppImage, .deb, .rpm)
```

Official signed and notarized macOS Apple Silicon (`darwin/arm64`) releases are built via Kiln CI ([`.kiln/workflows/release.yml`](.kiln/workflows/release.yml)) when pushing `v*` tags (`v0.1.x` series) and published to [GitHub Releases](https://github.com/hewenyu/orca/releases). See [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md) for signing contracts and selective upstream `git cherry-pick` sync.

---

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Shell boundaries, two-layer threat model, disabled upstream features, Agent Slots, Create/Dev modes |
| [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md) | `personal-brand.json` identity table, CLI launcher contract, Kiln CI & macOS notarization, upstream sync |
| [`docs/development.md`](docs/development.md) | Per-OS prerequisites, isolated dev profiles, builds, stack best-practice skills, troubleshooting |
| [`AGENTS.md`](AGENTS.md) | Standing orders for agent sessions and the `agy` + `Codex` adversarial audit loop |
| [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md) · [`.github/SECURITY.md`](.github/SECURITY.md) | Contribution workflow and local security policy |

---

## Upstream Lineage & Acknowledgements

Sunshine is forked from [**stablyai/orca**](https://github.com/stablyai/orca) at upstream release **`v1.4.214`**:

- **Base Commit:** [`8b32a718cf04d28a728e72bd70b4564dfdf5d295`](https://github.com/stablyai/orca/commit/8b32a718cf04d28a728e72bd70b4564dfdf5d295) (`2026-12-21` — `perf(bots): read group composer options only for the addressed bot (#76313)`)
- **Sync Policy:** `main` mirrors `upstream/main`; `personal` carries Sunshine customizations and pulls selected upstream fixes via `git cherry-pick`.

Deep thanks to **Stably AI** and all [**Orca** contributors](https://github.com/stablyai/orca/graphs/contributors) for open-sourcing the desktop shell, terminal daemon host, worktree isolation engine, and orchestration foundation that made Sunshine possible.

---

## License

MIT — see [`LICENSE`](LICENSE).
