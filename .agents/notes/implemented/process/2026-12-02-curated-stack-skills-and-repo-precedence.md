# Agent Note: Curated stack best-practices skills remain subordinate to Orca rules and gates

Status: implemented

## Problem

Orca spans TypeScript contracts (`src/shared/`), Node.js 24 main/daemon/CLI processes (`src/main/`, `src/cli/`, `src/packages/`), a React 19 desktop/web renderer (`src/renderer/`), and an Expo/React Native mobile client (`mobile/`). Installing generic language and framework skills raises code quality across sessions, but uncurated third-party advice (such as Node `.ts` type-stripping without compilation, `node:test` over Vitest, Next.js SSR server actions, or blanket unit-test TDD) conflicts with Orca's build pipeline, ratchets, and test discipline, while sample `.test.ts` files shipped inside skills can trip `check-test-file-runners.mjs`.

## Decision

1. **Eight stack skills are vendored verbatim in `.agents/skills/` and linked in `.claude/skills/`** alongside `sustainable-engineering` and `doc-stewardship`:
   - **TypeScript & boundaries (`src/`, `config/`, `mobile/`, `tests/`)**: `typescript-best-practices`, `principle-type-system-discipline`, and `principle-boundary-discipline` (`cursor/plugins`), plus `typescript-advanced-types` (`wshobson/agents`).
   - **Node.js 24 backend, daemon, CLI & workers (`src/main/`, `src/cli/`, `src/packages/`, `config/scripts/`)**: `node` (`mcollina/skills`).
   - **React 19 renderer & component APIs (`src/renderer/`)**: `vercel-react-best-practices` and `vercel-composition-patterns` (`vercel-labs/agent-skills` `5a37a6329f`).
   - **Expo / React Native mobile (`mobile/`)**: `vercel-react-native-skills` (`vercel-labs/agent-skills` `5a37a6329f`).
2. **Repository rules and active Agent Notes always override third-party skill defaults:**
   - Toolchain stays `oxlint` + `oxfmt` + `ast-grep` + `electron-vite` / `tsc` + `Vitest` / `Playwright` (never ESLint, Prettier, Biome, `ts-node`, or Node `.ts` type-stripping imports in shipped packages).
   - Testing follows `AGENTS.md` ("Tests are the exception", `ORCA_BACKGROUND_LAUNCH=1`, Golden E2E journeys for UI flows; never adopt `node:test` for `src/` or commit mock-heavy unit tests).
   - Renderer work applies `vercel-react-best-practices` client/rerender/bundle/JS rules (`async-*`, `bundle-*`, `rerender-*`, `rendering-*`, `js-*`) and `vercel-composition-patterns` while ignoring Next.js-only `server-*` RSC/Server-Action guidance and obeying `docs/STYLEGUIDE.md` plus `check:react-compiler-compat-ratchet`.
   - Mobile work applies `vercel-react-native-skills` while obeying `check:mobile-react-compiler-hazard-ratchet` and `mobile/pnpm-lock.yaml` shared-dependency gates.
3. **Vendored copies stay byte-identical and isolated from repo source scanners:**
   - `.gitignore` allowlists the ten curated skills explicitly while continuing to ignore ad-hoc machine-local installs.
   - `.oxfmtrc.json`, `.oxlintrc.json`, `check-changed-code-quality.mjs`, `check-changed-selection.mjs`, and `check-test-file-runners.mjs` skip `.agents/skills/` and `.claude/skills/` so reference assets (such as `.agents/skills/node/rules/assets/graceful-server.test.ts`) are never reformatted or flagged as uncollected Vitest suites.
   - `verify-md-links.mjs` scans all `SKILL.md` and `rules/*.md` files across the vendored skills and narrowly excludes `.agents/skills/vercel-react-best-practices/AGENTS.md` (an upstream concatenated bundle whose inlined `./*.md` links omit `rules/`), preserving byte-for-byte upstream integrity.

## Alternatives considered

- **Hand-edit `.agents/skills/vercel-react-best-practices/AGENTS.md` or delete `.agents/skills/node/rules/assets/*.test.ts`.** Rejected: mutating vendored skill trees breaks upstream provenance verification and complicates future skill updates.
- **Exclude all of `.agents/skills/**` from `verify-md-links.mjs`.** Rejected: overly broad exclusion would miss broken links in `SKILL.md` and `rules/*.md` files.
- **Also vendor generic `tdd` or Go/Rust framework skills.** Rejected: generic `tdd` encourages pervasive unit-test ceremony that directly contradicts Orca's "Tests are the exception" standing order, and Orca has no Go code and only narrow native helpers with project-specific contracts.

## Consequences

- Claude Code, Codex, and Antigravity gain domain best practices for TypeScript, Node 24, React 19, and React Native/Expo in every Git worktree off `personal` without per-machine setup.
- `AGENTS.md` states the precedence rule explicitly and links this note so agents never let a third-party skill override Orca's build, lint, UI, or testing invariants.
