# Contributing to Sunshine

Sunshine (`hewenyu/orca`) develops on `personal`. Report security vulnerabilities privately via [`SECURITY.md`](./SECURITY.md).

## Local Setup

Follow [`docs/development.md`](../docs/development.md) for OS prerequisites, dev profiles, builds, and troubleshooting. Quick start:

```bash
pnpm install
pnpm dev
```

For agent-launched or automated dev runs that should not steal desktop focus, run `ORCA_BACKGROUND_LAUNCH=1 pnpm dev`.

## Standing Rules and Governance

All branch rules (`main` mirrors `upstream/main`; cut feature branches from `personal` and open PRs against `personal`), fork identity, cross-platform checks, design-system rules, comment hygiene, and the `agy` + `Codex` audit loop live in [`AGENTS.md`](../AGENTS.md). Documentation placement lives in [`docs/AGENTS.md`](../docs/AGENTS.md), and decision rationale lives in [`.agents/notes/README.md`](../.agents/notes/README.md).

### Type Declarations: Prefer `.ts` Over `.d.ts`

Put project-owned types in `.ts` files. Reserve `.d.ts` for ambient shims (such as `env.d.ts`). Because `skipLibCheck: true` applies to project `.d.ts` files, unresolved type references there silently widen to `any`. CI rejects project-owned `.d.ts` files under `src/preload/` and `src/shared/`.

## Checks Before Opening a PR

Run the scoped checks in [`AGENTS.md`](../AGENTS.md) and [`docs/development.md`](../docs/development.md#local-verification-matrix) while iterating, then run `pnpm run check:governance` and `pnpm check:changed` before pushing.

Use `pnpm test` instead of raw `vitest` so Vitest reuses its transform cache:

```bash
pnpm test src/main/runtime/rpc/methods/orchestration/messaging/two-layer-mail-guard.test.ts --maxWorkers=2
pnpm test:changed src/main/runtime --maxWorkers=2
```

## Pull Requests

Keep each PR focused on one change, summarize what changed and why, list the exact commands run to verify it, and link any updated `.agents/notes/` record. Do not bump versions or tags unless requested.
