# Orca Personal

Orca Personal (`hewenyu/orca`, branch `personal`) is a desktop multi-agent IDE forked from `stablyai/orca` around a strict **two-layer dictator architecture** for long-lived software repositories.

## Architecture Overview

- **Two-layer dictator topology:** Layer 1 holds one Sole Dictator. Layer 2 holds frontline workers spawned by that dictator. Layer 2 workers cannot spawn Orca Layer 3 workers, create or switch runs, or send peer messages to sibling workers; they communicate only with their owning Layer 1 Dictator. Each harness may still run its own native internal subagents inside a single Layer 2 task.
- **Three supported harnesses:** `antigravity` (`agy`), `claude` (Claude Code), and `codex` (Codex). Credentials, model selection, and MCP server configuration stay inside each local harness.
- **Agent Slots and multi-instance decoupling:** Configure multiple named Agent Slots per harness in `GlobalSettings.personalAgentSlots`, with per-slot preference notes and one designated dictator. The same harness or slot can run concurrently as Layer 1 Dictator and independent Layer 2 Worker instances with isolated sessions and runtime state.
- **Create Mode and Dev Mode:** Author and version two-layer team bindings and workflow batons in repo-local `.orca/orchestration.json` (`schemaVersion: 1`, monotonic `revision`). Edits saved during an active Dev Mode worker baton queue a pending hot reload and activate on the next `worker_done` handoff boundary without killing the in-flight worker.
- **Side-by-side fork isolation:** Packaged as `Orca Personal` (`com.hewenyu.orca.personal`, `orca-personal://`, `orca-personal` CLI on macOS/Linux, `orca-dev-personal` in dev) so it coexists with upstream `Orca` without colliding on `userData`, launchd jobs, URL schemes, or auto-updater feeds.

## Quick Start

Install Node 24 (`>= 24.16.0`), the `pnpm` version in [`package.json`](package.json), and the Bun version in [`config/.bun-version`](config/.bun-version).

```bash
pnpm install
ORCA_BACKGROUND_LAUNCH=1 pnpm dev
```

For full per-OS prerequisites, dev profiles, and troubleshooting, see [`docs/development.md`](docs/development.md).

## Common Commands

```bash
# Scoped typechecks (incremental bun check; never run raw tsc)
pnpm tc:node
pnpm tc:web
pnpm tc:cli

# Scoped unit test run
pnpm test <path-to-test> --maxWorkers=2

# Governance checks (doc budgets, Agent Notes, Markdown links, ownership, brand isolation)
pnpm run check:governance

# Pre-push changed-scope check
pnpm check:changed

# Platform packages
pnpm run build:mac
pnpm run build:win
pnpm run build:linux
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — Shell boundaries, two-layer topology enforcement, disabled upstream features, Agent Slots, and Create/Dev modes.
- [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md) — Fork brand identity (`personal-brand.json`), CLI launcher contract, build targets, and selective upstream `git cherry-pick` sync.
- [`docs/development.md`](docs/development.md) — Local environment setup, dev profiles, builds, and troubleshooting.
- [`AGENTS.md`](AGENTS.md) — Standing orders for agent sessions and the `agy` + `Codex` audit loop.
- [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md) and [`.github/SECURITY.md`](.github/SECURITY.md) — Contribution workflow and local security policy.

## License

MIT — see [`LICENSE`](LICENSE).
