# Agent Note: Consolidate Orca Personal docs into docs/, archive upstream docs, and enforce unslop hygiene

Status: implemented

## Problem

Keeping fork documentation inside `docs/personal/` while leaving upstream `stablyai/orca` marketing sites (`docs/site/`), translated READMEs (`docs/readme/`), telemetry plans, connectors, and bug reproductions at top-level `docs/` split truth across two trees. Root `README.md`, `docs/development.md`, `.github/CONTRIBUTING.md`, and `.github/SECURITY.md` still advertised upstream mobile, SSH remote, embedded browser, and `stablyai/orca` workflows that contradict Orca Personal's Phase 1 boundaries. At the same time, bulk-merging `main` into `personal` forced repeated conflict resolution across stripped upstream docs and code, and ad-hoc prose filler accumulated in docs and code comments.

## Decision

1. **Archive upstream-only docs under `docs/archive/upstream/`:** Move `docs/site`, `docs/readme`, `docs/bug-reproductions`, `docs/relay-region-correction`, `docs/telemetry`, `docs/connectors`, `docs/assets`, and `docs/agents-md-refs/protected-telemetry-milestones` via `git mv` into `docs/archive/upstream/` with a short `docs/archive/upstream/README.md`. Exclude `docs/archive/**` from `verify-md-links.mjs`, `.oxfmtrc.json`, active doc budgets, and brand-isolation scans while keeping the directory tracked in Git (`.gitignore`) for reference.
2. **Promote canonical Orca Personal docs to top-level `docs/`:** Move `docs/personal/architecture.md` and `docs/personal/packaging-and-sync.md` to `docs/architecture.md` and `docs/packaging-and-sync.md`, remove `docs/personal/`, and budget `README.md`, `AGENTS.md`, `docs/AGENTS.md`, `docs/architecture.md`, `docs/packaging-and-sync.md`, `docs/development.md`, and `.agents/notes/` in `scripts/governance/doc-budgets.manifest.json`.
3. **Adopt selective `git cherry-pick` for upstream sync:** Keep `main` as a clean fast-forward mirror of `upstream/main`, and pull individual upstream fixes into `personal` with `git cherry-pick` instead of bulk `git merge main`.
4. **Enforce `unslop` comment and prose hygiene:** Rewrite root `README.md`, `docs/development.md`, `.github/CONTRIBUTING.md`, `.github/SECURITY.md`, active `docs/`, and `.agents/notes/` in single-mode Diátaxis prose free of AI filler and empty metaphor nouns (`surface`), and route public CLI/packaging contracts out of source comments into `docs/packaging-and-sync.md`.

## Alternatives considered

- **Keep `docs/personal/` separate indefinitely:** Rejected because every contributor and agent has to navigate two competing doc trees (`docs/personal/` vs top-level `docs/` and upstream `README.md`), causing stale `stablyai/orca` instructions to mislead sessions.
- **Delete all upstream docs instead of archiving them:** Rejected because keeping frozen snapshots under `docs/archive/upstream/` preserves historical context (such as `terminal-perf.md`, `fleet-perf-gate.md`, and feature-wall asset sources) for selective upstream cherry-picks without cluttering active docs or breaking governance checks.
- **Continue bulk `git merge main` into `personal`:** Rejected because bulk merges reintroduce deleted/archived upstream docs and stripped features on every upstream sync; selective `git cherry-pick` keeps `personal` intentional and low-conflict.

## Consequences

- `docs/` holds one unified, current-state documentation tree for Orca Personal; `docs/archive/upstream/` holds frozen upstream reference files outside active link, format, and budget gates.
- `check:governance` validates budgets across `README.md`, `AGENTS.md`, `docs/AGENTS.md`, `docs/architecture.md`, `docs/packaging-and-sync.md`, `docs/development.md`, and `.agents/notes/`, and excludes `docs/archive/**` from link checks.
- Upstream syncs use `git cherry-pick` from `main` into `personal`, superseding the earlier `docs/personal/` split recorded in [2026-12-21-orca-personal-fork-identity-and-branch-model.md](../architecture/2026-12-21-orca-personal-fork-identity-and-branch-model.md).
