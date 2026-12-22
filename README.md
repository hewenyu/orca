# Orca Personal

Orca Personal (`hewenyu/orca`, branch `personal`) is a desktop multi-agent IDE forked from `stablyai/orca` around a strict **two-layer dictator architecture** for long-lived software repositories.

## Architecture Overview

- **Two-layer dictator topology:** Layer 1 holds one Sole Dictator, and Layer 2 holds frontline workers spawned by that dictator. Layer 2 workers communicate only with their owning Layer 1 Dictator; they cannot spawn Orca Layer 3 workers, create or switch runs, or message sibling workers. Each harness may still run its own native internal subagents inside a single Layer 2 task.
- **Three supported harnesses:** `antigravity` (`agy`), `claude` (Claude Code), and `codex` (Codex). Credentials, model selection, and MCP server configuration stay inside each local harness.
- **Agent Slots and multi-instance decoupling:** Configure multiple named Agent Slots per harness in `GlobalSettings.personalAgentSlots`, with per-slot preference notes and one designated dictator. The same harness or slot can run concurrently as Layer 1 Dictator and independent Layer 2 Worker instances. Every instance runs in an isolated session and runtime state.
- **Create Mode and Dev Mode:** Author and version two-layer team bindings and workflow batons in repo-local `.orca/orchestration.json` (`schemaVersion: 1`, monotonic `revision`). Edits saved while Dev Mode workers are running queue a pending hot reload without killing in-flight workers. The new revision activates once all in-flight Layer 2 workers in the current wave finish (`inFlightWorkerDispatchIds` drains).
- **Side-by-side fork isolation:** Packaged as `Orca Personal` (`com.hewenyu.orca.personal`, `orca-personal://`, `orca-personal` CLI on macOS/Linux, `orca-personal-dev` in dev, and `orca-dev-personal` for dev `userData`). It coexists with upstream `Orca` without colliding on `userData`, launchd jobs, URL schemes, or auto-updater feeds.

## Quick Start

Install Node 24 (`>= 24.16.0`), the `pnpm` version in [`package.json`](package.json), and the Bun version in [`config/.bun-version`](config/.bun-version).

```bash
pnpm install
ORCA_BACKGROUND_LAUNCH=1 pnpm dev
```

For per-OS prerequisites, dev profiles, scoped checks, and troubleshooting, see [`docs/development.md`](docs/development.md). For platform packaging (`build:mac`, `build:win`, `build:linux`), see [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md).

## Common Commands

```bash
pnpm tc:node && pnpm tc:web && pnpm tc:cli   # Scoped typechecks (never raw tsc)
pnpm test <path-to-test> --maxWorkers=2      # Scoped unit test run
pnpm run check:governance                    # Doc budgets, notes, links, ownership, brand gate
pnpm check:changed                           # Pre-push changed-scope check
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md) — Shell boundaries, two-layer topology enforcement, disabled upstream features, Agent Slots, and Create/Dev modes.
- [`docs/packaging-and-sync.md`](docs/packaging-and-sync.md) — Fork brand identity (`personal-brand.json`), CLI launcher contract, build targets, and selective upstream `git cherry-pick` sync.
- [`docs/development.md`](docs/development.md) — Local environment setup, dev profiles, builds, and troubleshooting.
- [`AGENTS.md`](AGENTS.md) — Standing orders for agent sessions and the `agy` + `Codex` audit loop.
- [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md) and [`.github/SECURITY.md`](.github/SECURITY.md) — Contribution workflow and local security policy.

## License

MIT — see [`LICENSE`](LICENSE).
