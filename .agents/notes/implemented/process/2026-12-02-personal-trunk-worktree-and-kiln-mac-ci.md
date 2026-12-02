# Agent Note: Personal trunk with worktrees and Kiln Mac CI, not editing upstream main or GitHub Actions

Status: implemented

## Problem

`hewenyu/orca` forks upstream `stablyai/orca` to evolve custom capabilities long-term while periodically pulling upstream features and fixes. Committing custom work directly to `main` pollutes the upstream mirror and creates recurring conflicts. In addition, GitHub Actions is intentionally disabled on `hewenyu/orca`, multiple coding agents (Claude Code, Codex, Antigravity) collaborate across parallel Git worktrees, and Orca's local preflight scripts (`check-changed.mjs`, `check-changed-code-quality.mjs`) default their diff base to `origin/main` unless explicitly overridden.

## Decision

1. **Branch topology and upstream isolation.**
   - Remote `upstream` points to `https://github.com/stablyai/orca.git` with push disabled (`no_push`).
   - Branch `main` (`origin/main`) mirrors `upstream/main` exclusively via fast-forward sync (`git fetch upstream && git checkout main && git merge --ff-only upstream/main && git push origin main`). No custom commits land on `main`.
   - Branch `personal` (`origin/personal`) is the custom integration trunk. Upstream updates enter `personal` via explicit merge commits from `main` (inside a dedicated sync worktree off `personal`), resolving conflicts against `.agents/notes/` decisions.
2. **Worktree-first development and diff base.**
   - Every feature, fix, or upstream merge runs in an isolated Git worktree branched from `personal` (`git worktree add ../orca-<slug> -b <type>/<slug> personal`), never directly on `personal` or `main`.
   - Because `check-changed.mjs` falls back to `origin/main` when `ORCA_CODE_QUALITY_BASE` is unset, worktrees off `personal` pass `ORCA_CODE_QUALITY_BASE=personal` (or `--base=personal` / `origin/personal`) so local gates check only the worktree's delta against `personal`.
3. **Agent parity and repo-tracked governance skills.**
   - Root and subtree `AGENTS.md` files are paired with one-line `@AGENTS.md` `CLAUDE.md` files (`CLAUDE.md`, `tests/CLAUDE.md`, `tests/e2e/CLAUDE.md`, `src/main/daemon/CLAUDE.md`, `src/renderer/src/components/native-chat/composer/CLAUDE.md`) so Claude Code, Codex, and Antigravity load identical standing orders in every worktree.
   - Governance skills `sustainable-engineering` and `doc-stewardship` from `dsh-osc` are tracked in `.agents/skills/` with `.claude/skills/` links (unignored narrowly in `.gitignore` and excluded from `oxfmt`/`oxlint` so vendored files remain byte-identical to `dsh-osc`), ensuring fresh worktrees inherit both skills without per-machine bootstrap.
4. **Kiln (`kilnflow.dev`) Mac CI and signed `v*` releases, upstream workflows preserved.**
   - `.kiln/workflows/ci.yml` and `.kiln/runtimes.lock` run governance checks, typecheck, ratchets, Swift/Rust macOS helper builds, and ad-hoc `darwin/arm64` `Orca.app` packaging on Kiln for pushes and PRs targeting `personal` without touching signing secrets.
   - `.kiln/workflows/release.yml` runs on `v*` tags (`environment: macos-release` + `environment: release`), reusing the account's `DEVELOPER_ID_P12` and `kiln-notary` (`APPLE_TEAM_ID=H6C3ZX4NPQ`) via Kiln's ephemeral `$KILN_KEYCHAIN` to Developer-ID-sign, Apple-notarize, staple, Gatekeeper-verify (`spctl`), and publish `Orca-<tag>-arm64.dmg` and `Orca-<tag>-arm64-mac.zip` to GitHub Releases.
   - `config/scripts/build-identity/build-source-commit.mjs` honors `ORCA_BUILD_COMMIT` (40-hex SHA), and `config/electron-builder.config.cjs` plus `config/scripts/desktop-distribution/macos/sign-mac-app.mjs` honor `APPLE_TEAM_ID`, `ORCA_RELEASE_GITHUB_OWNER`, and `KILN_KEYCHAIN` while defaulting to upstream values when unset.
   - Upstream `.github/workflows/` stays untouched in the tree as the reference contract for Linux, Windows, and mobile pipelines and to avoid merge conflicts when syncing `main`.

## Alternatives considered

- **Develop directly on `main` and cherry-pick or rebase onto `upstream/main`.** Rejected: rebasing a long-lived custom fork rewrites history across active worktrees and breaks merge-base tracking; keeping `main` fast-forward-only makes upstream sync trivial and auditable.
- **Delete or rewrite `.github/workflows/` since GitHub Actions is disabled.** Rejected: upstream edits `.github/workflows/` frequently; deleting or rewriting those files manufactures noisy merge conflicts on every `main -> personal` sync while losing upstream's cross-platform build reference.
- **Install `dsh-osc` skills only in `~/` global directories instead of tracking `.agents/skills/` and `.claude/skills/` on `personal`.** Rejected: repo-tracked skills travel with `personal` across machines, Kiln AI nodes, and isolated worktrees, while wildcard ignores (`/.agents/skills/*` with explicit `!` allowlists) still keep unrelated machine-local skills out of Git.
- **Rely on default `pnpm check:changed` without setting `ORCA_CODE_QUALITY_BASE=personal`.** Rejected: `check-changed.mjs` resolves `origin/main` before `main`, which after `personal` diverges would re-scan every historical fork commit on each feature worktree run.

## Consequences

- Every agent session (Claude Code, Codex, Antigravity) starting in any worktree off `personal` reads the same branch, worktree, diff-base, and Kiln CI rules via `AGENTS.md` / `CLAUDE.md`.
- Merging `main` into `personal` touches only `.gitignore`, `.oxfmtrc.json`, `.oxlintrc.json`, `AGENTS.md`, and `build-source-commit.mjs` among upstream-tracked files, keeping upstream sync friction minimal.
- `kiln lint` validates `.kiln/workflows/ci.yml` and `.kiln/runtimes.lock`; `verify-agent-notes.mjs` and `verify-md-links.mjs` enforce decision-note and link integrity in Kiln's `governance` job.
