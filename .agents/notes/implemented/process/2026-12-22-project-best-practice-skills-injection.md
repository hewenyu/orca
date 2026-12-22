# Agent Note: Commit curated tech-stack best-practice skills into .agents/skills, not machine-local installs

Status: implemented

## Problem

Orca Personal spans TypeScript, Electron, React 19, Tailwind CSS v4, shadcn/ui, Node.js 24, Vite 8, Vitest 5, Playwright, Zod, Rust, and Swift, yet `.gitignore` previously excluded `.agents/skills/`, `.claude/skills/`, and `skills-lock.json`. Fresh agent sessions and dispatched workers (`agy`, `Claude Code`, `Codex`) therefore lacked shared, repository-versioned coding best practices, causing silent drift in TypeScript modeling, Electron IPC security, React rendering, and schema validation.

## Decision

Stop ignoring `.agents/skills/`, `.claude/skills/`, and `skills-lock.json` in [`.gitignore`](../../../../.gitignore), install 16 vetted tech-stack skills via `npx skills add -p -a antigravity -a claude-code -a codex`, and lock them in [`skills-lock.json`](../../../../skills-lock.json). Allow `skills-lock.json` in [`check-root-directory-entries.mjs`](../../../../.github/scripts/check-root-directory-entries.mjs). Exclude `.agents/skills/**`, `.claude/skills/**`, and `skills-lock.json` from `oxlint`, `oxfmt`, `check-test-file-runners.mjs`, `verify-md-links`, and Electron app packaging ([`electron-builder.config.cjs`](../../../../config/electron-builder.config.cjs)) so vendored skill files stay hash-faithful and never ship in `app.asar`. Document the active skill set in [`docs/development.md`](../../../../docs/development.md#project-best-practice-skills) and point to it from [`AGENTS.md`](../../../../AGENTS.md).

## Alternatives considered

- **Keep skills machine-local (`-g` / gitignored):** Rejected because worktrees, CI contributors, and fresh machines lose best-practice coverage silently, and agents diverge depending on personal home directories.
- **Install conflicting or bare-Bash-preapproving skills (`mcollina/skills@typescript-magician`, `shadcn-ui/ui@shadcn`, `giuseppe-trisciuoglio/developer-kit@shadcn-ui`, `prowler-cloud/prowler@zod-4`, generic Zustand skills):** Rejected because `typescript-magician` instructs agents to run raw `tsc --noEmit` (forbidden by `AGENTS.md`), `shadcn-ui/ui@shadcn` runs unpinned `` !`npx shadcn@latest info --json` `` via shell preprocessing, `giuseppe-trisciuoglio/developer-kit@shadcn-ui` and `prowler-cloud/prowler@zod-4` pre-approve bare `Bash` in `allowed-tools` (replaced with zero-`allowed-tools` `jezweb/claude-skills@shadcn-ui` and `pproenca/dot-skills@zod`), and generic Zustand selector advice contradicts [`src/renderer/src/store/AGENTS.md`](../../../../src/renderer/src/store/AGENTS.md) and its 15 store ratchets.
- **Copy skills into `skills/`:** Rejected because `skills/` holds Orca Personal's bundled runtime skills shipped inside the desktop app for end users, whereas `.agents/skills/` holds development-time guidance for agents editing this repository.

## Consequences

- Every `agy`, `Claude Code`, and `Codex` session opened in this repository or its worktrees discovers the same 16 stack best-practice skills from `.agents/skills/` (and `.claude/skills/`). Discovery does not imply automatic model-initiated invocation for every skill: the three `cursor/plugins` skills (`typescript-best-practices`, `principle-type-system-discipline`, `principle-boundary-discipline`) set `disable-model-invocation: true`, with `typescript-best-practices` scoped via `paths: ["**/*.ts", "**/*.tsx"]` for path-based attachment and explicit reading in other harnesses.
- No installed skill uses shell preprocessing or pre-approves bare `Bash` (only `rust-best-practices` lists `allowed-tools`, narrowly scoped to Cargo/Rust toolchain commands).
- Third-party skill links and helper scripts remain isolated from Orca Personal's runtime bundle and linter noise; repo standing orders explicitly win on any conflict.
- Skills can be audited and refreshed reproducibly through `skills-lock.json`.
