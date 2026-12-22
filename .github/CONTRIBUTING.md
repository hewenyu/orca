# Contributing to Orca Personal

Orca Personal (`hewenyu/orca`) develops on the `personal` branch. Report security vulnerabilities privately using [`SECURITY.md`](./SECURITY.md).

## Local Setup

Install Node 24 (`>= 24.16.0`), the `pnpm` version in `packageManager` in [`package.json`](../package.json), and the Bun version in [`config/.bun-version`](../config/.bun-version). `pnpm install` compiles native modules (`node-pty`), so install a C++ toolchain and Python 3 (Xcode Command Line Tools on macOS, Visual Studio Build Tools on Windows, `build-essential` and Electron libraries on Linux).

```bash
pnpm install
ORCA_BACKGROUND_LAUNCH=1 pnpm dev
```

`pnpm dev` in a linked Git worktree uses an isolated `orca-dev-personal-wt` profile and ports, so multiple worktrees run side by side. See [`docs/development.md`](../docs/development.md) for OS packages, dev profiles, builds, and troubleshooting.

## Branching and Governance (`dsh-osc`)

- Keep `main` as a clean mirror of `upstream/main`. Cut feature branches from `personal` (for example `feat/two-layer-hot-reload`, `fix/slot-normalization`) and open all PRs against `personal`.
- Follow [`AGENTS.md`](../AGENTS.md) and [`docs/AGENTS.md`](../docs/AGENTS.md). Keep current-state docs in `docs/` and decision rationale with `## Alternatives considered` in [`.agents/notes/`](../.agents/notes/README.md).
- Run `agy` for implementation and coordination, and dispatch a read-only `Codex` worker via Orca orchestration to audit non-trivial slices before committing or merging to `personal`.

## Code Guidelines

- Never hardcode `com.stablyai.orca`, `stablyai/orca`, or `Orca` for fork identity; read [`personal-brand.json`](../src/shared/app-lifecycle/identity/personal-brand.json).
- Guard macOS, Linux, and Windows differences behind runtime checks, use `CmdOrCtrl` in Electron menu accelerators, and build paths with `path.join`. See [`docs/agents-md-refs/cross-platform-support.md`](../docs/agents-md-refs/cross-platform-support.md).
- Never assume every workspace is a Git worktree; folder workspaces are first-class.
- Follow [`docs/STYLEGUIDE.md`](../docs/STYLEGUIDE.md) and [`src/renderer/src/store/AGENTS.md`](../src/renderer/src/store/AGENTS.md) for renderer changes.
- Default to no comments; add a concise one-line `why` only when code cannot speak for itself.

### Type Declarations: Prefer `.ts` Over `.d.ts`

Put project-owned types in `.ts` files. Reserve `.d.ts` for ambient shims (such as `env.d.ts`). Because `skipLibCheck: true` applies to project `.d.ts` files, unresolved type references there silently widen to `any`. CI rejects project-owned `.d.ts` files under `src/preload/` and `src/shared/`.

## Checks Before Opening a PR

Run targeted checks while iterating, then run governance and changed-scope checks before pushing. Never run raw `tsc` or the full test suite locally:

```bash
pnpm tc:node
pnpm tc:web
pnpm tc:cli
pnpm test <path-to-test> --maxWorkers=2
pnpm run check:governance
pnpm check:changed
```

Add unit tests only for logic where a silent regression is costly (parsers, security boundaries, persistence/migrations, concurrency/state-machine invariants, cross-platform paths). See [`docs/agents-md-refs/test-antipatterns.md`](../docs/agents-md-refs/test-antipatterns.md). Prove UI changes with `ORCA_BACKGROUND_LAUNCH=1`, Playwright CDP screenshots, or `pnpm fixtures:shot <id>` ([`docs/agents-md-refs/component-fixtures.md`](../docs/agents-md-refs/component-fixtures.md)).

### Targeting Local Tests

Use `pnpm test` instead of raw `vitest` so Vitest reuses its transform cache:

```bash
pnpm test src/main/runtime/rpc/methods/orchestration/messaging/two-layer-mail-guard.test.ts --maxWorkers=2
pnpm test:changed src/main/runtime --maxWorkers=2
```

When a file passes alone but fails in a group, add `// @orca-isolated-worker` to that test file.

## Pull Requests

Keep each PR focused on one change, summarize what changed and why, list the exact commands run to verify it, and link any updated `.agents/notes/` record. Do not bump versions or tags unless requested.
