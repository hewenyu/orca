# Sunshine — Standing Orders

Sunshine (`hewenyu/orca`) is a fork of `stablyai/orca` focused on a strict two-layer dictator multi-agent IDE. See [architecture](docs/architecture.md) and [packaging & sync](docs/packaging-and-sync.md).

## Fork, Branch, and Brand

- Keep `main` as a clean mirror of `upstream/main`; cut all feature branches from `personal` and open all PRs against `personal`. Sync selected upstream fixes into `personal` via `git cherry-pick`.
- Never hardcode `com.stablyai.orca`, `Orca`, or legacy `Orca Personal` for fork identity; read [personal-brand.json](src/shared/app-lifecycle/identity/personal-brand.json) (`Sunshine` / `com.hewenyu.sunshine`) ([note](.agents/notes/implemented/architecture/2026-12-22-rebrand-to-sunshine.md)).
- `docs/` is Sunshine's unified documentation tree; upstream-only docs live archived under `docs/archive/upstream/` ([note](.agents/notes/implemented/process/2026-12-22-dsh-osc-doc-consolidation-and-unslop.md)).

## Governance (`dsh-osc`) and Audit Loop

- Follow [docs/AGENTS.md](docs/AGENTS.md) (one home per fact; current state in `docs/`, rationale in `.agents/notes/`).
- Search `.agents/notes/{implemented,rejected,proposed}` before non-trivial design; record new architectural or process decisions in `.agents/notes/` with `## Alternatives considered` ([format](.agents/notes/README.md)).
- Collaboration loop: `agy` builds and coordinates; dispatch a `Codex` worker via Orca orchestration for read-only adversarial audit before committing or merging non-trivial slices to `personal` ([note](.agents/notes/implemented/process/2026-12-21-dsh-osc-governance-and-codex-audit-loop.md)).
- Run `pnpm run check:governance` on every change touching docs, notes, or governance scripts.

## Never Steal Focus

- Run tests and agent-launched apps with `ORCA_BACKGROUND_LAUNCH=1`. Never show, focus, or activate windows on the user's desktop; use CDP screenshots of hidden renderers.

## Checks

- Run `pnpm check:changed` once before pushing. Never `--no-verify`.
- While iterating, run only touched scopes: `pnpm test <file> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `oxlint`/`oxfmt` on touched files. Never run the full test suite locally.
- When a check fails, fix the cause before re-running. When it fails twice, stop and report.
- **Never run raw `tsc`.** Use `pnpm tc:node|tc:web|tc:cli` (incremental `bun check`).

## Repo Rules

- **Project best-practice skills:** Follow the versioned stack skills in `.agents/skills/` (`.claude/skills/` symlinks for Claude Code) for TypeScript, Electron, React, Tailwind/shadcn, Node.js, Vite/Vitest, Playwright, Zod, Rust, and Swift; repo standing rules (`AGENTS.md`, store rules, `pnpm tc:*`) take precedence on any conflict ([setup](docs/development.md#project-best-practice-skills)).
- **Tests are the exception.** Prove changes by running them (CDP screenshot, CLI, script). Commit unit tests only for costly silent regressions (parsers/codecs, security boundaries, persistence/migrations, concurrency/state-machine invariants, cross-platform paths). See [test anti-patterns](docs/agents-md-refs/test-antipatterns.md).
- **Renderer store:** Use `useAppStoreKey`, `useAppStoreEntry`, or `useAppStoreFields` from `@/store/use-app-store-keys` and `appStoreActions` for writes ([store guidance](src/renderer/src/store/AGENTS.md)).
- **Design system:** Follow [docs/STYLEGUIDE.md](docs/STYLEGUIDE.md), tokens in `src/renderer/src/assets/main.css`, and shadcn components in `src/renderer/src/components/ui/`.
- **Electron UI validation:** Use Playwright CDP on hidden renderers and `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)); use seeded or fixture data only.
- **Default to no comments.** Reshape confusing code instead of explaining it; encode warnings into types, tests, or ratchets; put contracts in `docs/` and rationale in `.agents/notes/`. Keep only external quirks, public SDK docstrings, formatter or explained linter directives, license headers, or one-line note/issue links.
- **Lead human replies with plain outcomes.** Give 1–3 plain sentences on what changed, who hits it under what condition, and the next step or decision; place `file:line`, commands, and raw evidence below.
- **Use idiomatic terms, never dictionary calques.** Keep code symbols literal; in non-English prose, use native domain terms per [docs/AGENTS.md](docs/AGENTS.md).

## Supported Citizens & Footguns

- **Cross-Platform (mac/linux/windows):** Read [cross-platform-support.md](docs/agents-md-refs/cross-platform-support.md) before changing platform paths, shells, shortcuts, or native code.
- **Folder Workspaces:** Never assume every workspace is a git worktree.
- **Out of Phase 1 scope:** Remote hosts (SSH / cross-machine dispatch), Mobile Emulator, worker-to-worker chat, nested Layer 3 orchestration, Embedded Browser, AI provider account management, MCP server management, Orca Cloud sign-in/sharing, and OS Keychain prompts ([architecture](docs/architecture.md)). Local mobile remote pairing & control is supported.
- **Git / GitHub:** Read [git-workflow.md](docs/agents-md-refs/git-workflow.md) before changing `git`, `gh`, or source-control code.
