# AGENTS.md

Orca (`hewenyu/orca`) is a custom fork of upstream `stablyai/orca`, maintained on trunk branch `personal` under [`sustainable-engineering`](.agents/skills/sustainable-engineering/SKILL.md) and [`doc-stewardship`](.agents/skills/doc-stewardship/SKILL.md) governance ([fork & CI rationale](.agents/notes/implemented/process/2026-12-02-personal-trunk-worktree-and-kiln-mac-ci.md)).

# Branch, Upstream & Worktree Workflow

- **`main` is a read-only upstream mirror.** Never commit, merge custom work, or push feature changes to `main`; `main` only fast-forwards from `upstream/main` (`stablyai/orca`) and pushes to `origin/main` ([rationale](.agents/notes/implemented/process/2026-12-02-personal-trunk-worktree-and-kiln-mac-ci.md)).
- **`personal` is the custom trunk; develop in Git worktrees.** Create every feature, bugfix, or upstream-sync branch as a Git worktree off `personal` (`git worktree add ../orca-<slug> -b feat/<slug> personal`), run [`docs/development.md`](docs/development.md) setup (`pnpm install --frozen-lockfile`; plus `pnpm -C mobile install --frozen-lockfile` when touching `mobile/` or desktop packaging), and merge back into `personal`.
- **Syncing upstream features.** Fast-forward `main` from `upstream/main`, create a sync worktree from `personal` (`git worktree add ../orca-sync -b chore/sync-upstream personal`), run `git merge main`, resolve conflicts against [`.agents/notes/`](.agents/notes/README.md) decisions, pass gates, and merge into `personal`.
- **Always target `personal` as diff base.** `check-changed` defaults to `origin/main`; in any worktree off `personal`, set `ORCA_CODE_QUALITY_BASE=personal` (or `origin/personal`, or pass `--base=personal`; `--base=HEAD` covers uncommitted edits only).

# Repository Layout & Subtree Rules

```text
src/                 Electron main, preload, React renderer, CLI, shared contracts, workspace packages
mobile/   cloud/     Expo mobile client (mobile/pnpm-lock.yaml) and cloud services
native/   resources/ macOS Swift/C helpers, Windows/Linux native helpers, bundled assets
skills/              Product skills shipped inside Orca (not repo-governance skills)
docs/                Current-state docs, styleguide, development setup, and AGENTS refs
.agents/notes/       Decision memory: why a choice won and what lost (.agents/notes/README.md)
.agents/skills/      Vendored governance & TS/Node/React/RN skills (read-only; linked in .claude/skills/)
.kiln/               Kiln CI & signed macOS release workflows (.kiln/workflows/ci.yml, release.yml)
config/              Build, lint, typecheck, and ratchet scripts
```

Read subtree rules before touching their paths (Claude Code loads sibling `CLAUDE.md`; Codex and Antigravity must open them explicitly):
- `src/main/daemon/` → [`src/main/daemon/AGENTS.md`](src/main/daemon/AGENTS.md)
- `src/renderer/src/components/native-chat/composer/` → [`src/renderer/src/components/native-chat/composer/AGENTS.md`](src/renderer/src/components/native-chat/composer/AGENTS.md)
- `tests/` and `tests/e2e/` → [`tests/AGENTS.md`](tests/AGENTS.md), [`tests/e2e/AGENTS.md`](tests/e2e/AGENTS.md)

# Checks & CI (Kiln)

- **Local gate**: `ORCA_CODE_QUALITY_BASE=personal pnpm check:changed` runs format, lint, typecheck, direct importing tests, and path-selected ratchets, printing only failures. Run it once in the foreground (`timeout 900`, never background-poll with `sleep`) when done editing and after rebases/merges. Pass is cached; never rerun "to be sure", and never use `--no-verify`.
- **While iterating**: run only touched scopes: `ORCA_BACKGROUND_LAUNCH=1 pnpm test <file.test.ts> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `pnpm exec oxlint <files>`, `pnpm exec oxfmt --write <files>` ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- **Governance checks**: run `node .agents/skills/sustainable-engineering/scripts/verify-agent-notes.mjs --root . --base personal` and `node .agents/skills/sustainable-engineering/scripts/verify-md-links.mjs --root . --exclude 'docs/agent-skill-sharing-implementation-checklist.md' --exclude 'docs/relay-region-correction/RELAY-REGION-CORRECTION-PLAN.md' --exclude '.agents/skills/vercel-react-best-practices/AGENTS.md'` whenever editing docs, notes, skills, or instructions.
- **CI & Releases run on Kiln (`kilnflow.dev`), not GitHub Actions.** GitHub Actions is disabled on `hewenyu/orca`; keep `.github/workflows/` untouched as upstream cross-platform reference. Mac `darwin/arm64` PR/branch CI lives in [`.kiln/workflows/ci.yml`](.kiln/workflows/ci.yml) (ad-hoc signed, no secrets) and `v*` tag Developer ID signing + notarization + GitHub Release lives in [`.kiln/workflows/release.yml`](.kiln/workflows/release.yml); validate `.kiln/` edits with `kiln runtime lock` and `kiln lint`.

# Governance & Repo Rules

- **Search decision memory before designing.** Run `git grep -l -i "<term>" -- .agents/notes/implemented .agents/notes/rejected .agents/notes/proposed | xargs head -n 3` and read matches; never re-propose a rejected option without new evidence ([format](.agents/notes/README.md)).
- **One home per fact; separate facts from rationale.** `docs/` states how the system works now in present tense; lasting rationale and `## Alternatives considered` live in [`.agents/notes/`](.agents/notes/README.md) for non-trivial decisions ([skill](.agents/skills/sustainable-engineering/SKILL.md)).
- **Keep `personal` releasable and change face equal to review face.** Separate moves/renames/formatting from behavior changes; never edit released schemas, migrations, or cross-version wire fixtures in place; prove every new guard or ratchet fails on an invalid case before reverting.
- **Tests are the exception.** Prove changes by running them (app via CDP screenshot, CLI, script), not by committing low-value tests. Commit tests only where silent regression is costly: parsers/codecs/round-trips, security boundaries, persistence/migrations/data loss, concurrency/state-machine invariants, cross-platform paths — calling real code with minimal mocks. Critical user flows belong in `tests/e2e/golden-journeys`; perf contracts in `*.performance.test.*` ([anti-patterns](docs/agents-md-refs/test-antipatterns.md)).

# Design System & Electron UI Validation

- **Design system**: follow [`docs/STYLEGUIDE.md`](docs/STYLEGUIDE.md), tokens in `src/renderer/src/assets/main.css`, and primitives in `src/renderer/src/components/ui/`. Do not invent raw colors, font sizes, or shadows.
- **Background-only Electron launches**: always set `ORCA_BACKGROUND_LAUNCH=1`. Never reveal windows or steal focus (`show()`, `showInactive()`, `bringToFront()`, `app.focus()`, OS activation). Validate UI via hidden Playwright CDP screenshots with reproducible viewport/state, or `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)); rebuild modified launch-policy code before launching.

# Code Style, First-Class Citizens & Footguns

- **Reuse before reimplementing**, keep comments to concise 1-line "why" contracts, and **never name files/folders `helpers`, `utils`, `common`, or `misc`** — name concrete domain owners (`tab-group-state.ts`).
- **Third-party skills are subordinate to repo rules and notes.** `.agents/skills/` provides TypeScript, boundary/type, Node, React, and React Native guidance, but `AGENTS.md`, `.agents/notes/`, `oxlint`/`oxfmt`, `Vitest`/`Playwright`, and repo ratchets always win; never hand-edit vendored skills ([precedence](.agents/notes/implemented/process/2026-12-02-curated-stack-skills-and-repo-precedence.md)).
- **Every change must consider**:
  1. **Cross-platform (macOS / Linux / Windows)** — guard OS specifics at runtime and read [`docs/agents-md-refs/cross-platform-support.md`](docs/agents-md-refs/cross-platform-support.md) before touching processes, shells, shortcuts, paths, or native modules.
  2. **Remote hosts (SSH / WSL / `orcad`)**, **Mobile**, and **Folder Workspaces** (never assume every workspace is a git worktree).
- **Git / GitHub**: read [`docs/agents-md-refs/git-workflow.md`](docs/agents-md-refs/git-workflow.md) before changing `git`, `gh`, source-control, or review code (Git 2.25 baseline; bounded ref scans only).

# Editing These Instructions

Every `CLAUDE.md` imports `@AGENTS.md`; edit only `AGENTS.md`, keep rules 1–3 lines linking their home, and keep root `AGENTS.md` under 1,200 words.
