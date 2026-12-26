# Sunshine — Standing Orders

Sunshine (`hewenyu/orca`, branch `personal`) pairs a native NSH v0.6.1 UI (`v2/`) with a unified POSIX C++20 client, daemon, PTY host, and CLI (`cpp/`). Targets: **macOS `arm64`** and **Linux `x86_64` / `arm64`**. See [architecture](docs/architecture.md) and [packaging & sync](docs/packaging-and-sync.md).

## Fork, Branch, and Brand

- Keep `main` as a clean mirror of `upstream/main`; cut all feature branches from `personal` and open all PRs against `personal`. Sync selected upstream fixes into `personal` via `git cherry-pick`.
- Never hardcode upstream bundle IDs, legacy names, or upstream repo URLs for fork identity; read [personal-brand.json](v2/brand/personal-brand.json) (`Sunshine` / `com.hewenyu.sunshine`) ([note](.agents/notes/implemented/architecture/2026-12-22-rebrand-to-sunshine.md)).
- `docs/` is Sunshine's unified documentation tree; upstream-only docs live archived under `docs/archive/upstream/` ([note](.agents/notes/implemented/process/2026-12-22-dsh-osc-doc-consolidation-and-unslop.md)).

## Governance (`dsh-osc`) and Audit Loop

- Follow [docs/AGENTS.md](docs/AGENTS.md) (one home per fact; current state in `docs/`, rationale in `.agents/notes/`).
- Search `.agents/notes/{implemented,rejected,proposed}` before non-trivial design; record new architectural or process decisions in `.agents/notes/` with `## Alternatives considered` ([format](.agents/notes/README.md)).
- Collaboration loop: `agy` builds and coordinates; dispatch a `Codex` worker via Sunshine orchestration for read-only adversarial audit when live vendor CLIs are installed before merging non-trivial slices to `personal` ([note](.agents/notes/implemented/process/2026-12-21-dsh-osc-governance-and-codex-audit-loop.md)).
- Run `pnpm run check:governance` on every change touching docs, notes, or governance scripts.

## Never Steal Focus

- Run tests and agent-launched apps with `ORCA_BACKGROUND_LAUNCH=1`. Never show, focus, or activate windows on the user's desktop; run NSH UI tests inside `xvfb-run` on Linux.

## Checks

- Never use `--no-verify`.
- C++20 core: `cmake --build cpp/build -j$(nproc) && ctest --test-dir cpp/build --output-on-failure`.
- Agent adapter harnesses: `pnpm run verify:harnesses`.
- NSH typecheck & Linux packaging: `xvfb-run -a -s '-screen 0 1600x1000x24' node v2/scripts/ci.mjs linux`.
- Live daemon & GTK reconnect: `pnpm run verify:local`, `pnpm run verify:reconnect`.
- When a check fails, fix the cause before re-running. When it fails twice, stop and report.

## Repo Rules

- **Tests are the exception.** Prove changes by running them (NSH headless screenshot, CLI, harness script). Commit unit tests only for costly silent regressions (wire codecs, security boundaries, persistence, concurrency/state-machine invariants, cross-platform paths).
- **Self-contained `v2/`.** Keep UI modules, shared pure TypeScript helpers, locale catalogs, and macOS signing scripts inside `v2/`; never add imports outside `v2/`.
- **Default to no comments.** Reshape confusing code instead of explaining it; put contracts in `docs/` and rationale in `.agents/notes/`. Keep only external quirks, public SDK docstrings, formatter/linter directives, license headers, or one-line note links.
- **Lead human replies with plain outcomes.** Give 1–3 plain sentences on what changed, who hits it, and the next step; place `file:line`, commands, and raw evidence below.
- **Use idiomatic terms, never dictionary calques.** Keep code symbols literal per [docs/AGENTS.md](docs/AGENTS.md).

## Supported Citizens & Footguns

- **Targets:** POSIX only (`darwin/arm64`, `linux/x86_64`, `linux/aarch64`). No Windows or Intel Mac builds.
- **Folder Workspaces:** Never assume every workspace is a git worktree.
- **Out of Phase 1 scope:** Remote hosts (SSH / cross-machine dispatch), Mobile Emulator, worker-to-worker chat, nested Layer 3 orchestration, Embedded Browser, AI provider account management, MCP server management, cloud sign-in/sharing, and OS Keychain prompts ([architecture](docs/architecture.md)). Local mobile remote pairing & control is supported.
