# Agent Note: Consolidate Orca Personal docs into docs/, archive upstream docs, and enforce unslop hygiene

Status: implemented

## Problem

Keeping fork documentation inside `docs/personal/` while leaving upstream `stablyai/orca` marketing sites, translated READMEs, telemetry plans, connectors, and bug reproductions at top-level `docs/` split truth across two trees. Root `README.md`, `docs/development.md`, `.github/CONTRIBUTING.md`, and `.github/SECURITY.md` still advertised upstream mobile, SSH remote, embedded browser, and `stablyai/orca` workflows that contradicted Orca Personal's Phase 1 boundaries. At the same time, bulk-merging `main` into `personal` forced repeated conflict resolution across stripped upstream docs and code, and ad-hoc prose filler accumulated in docs and code comments.

## Decision

1. **Upstream-only docs live archived under `docs/archive/upstream/`:** Upstream docs are tracked under `docs/archive/upstream/` (documented in [`docs/archive/upstream/README.md`](../../../../docs/archive/upstream/README.md)) and excluded from active link checks, formatting, doc budgets, and brand-isolation scans.
2. **Canonical Orca Personal docs live at top-level `docs/`:** Active architecture, packaging, development, and documentation-standard guides live directly in `docs/` (`docs/personal/` is removed), budgeted in [`doc-budgets.manifest.json`](../../../../scripts/governance/doc-budgets.manifest.json) and routed in [`docs-ownership.manifest.json`](../../../../scripts/governance/docs-ownership.manifest.json).
3. **Upstream sync uses selective `git cherry-pick`:** `main` stays a clean fast-forward mirror of `upstream/main`, and individual upstream fixes enter `personal` via `git cherry-pick` instead of bulk `git merge main` (see [`docs/packaging-and-sync.md`](../../../../docs/packaging-and-sync.md)).
4. **Prose and comments follow `unslop` hygiene:** Active docs, root guides, and `.agents/notes/` use single-mode Diátaxis prose without AI filler or empty metaphors, and public CLI/packaging contracts live in `docs/` rather than code comments (enforced as standing orders in [`AGENTS.md`](../../../../AGENTS.md) and [`docs/AGENTS.md`](../../../../docs/AGENTS.md)).

## Alternatives considered

- **Keep `docs/personal/` separate indefinitely:** Rejected because every contributor and agent has to navigate two competing doc trees (`docs/personal/` vs top-level `docs/` and upstream `README.md`), causing stale `stablyai/orca` instructions to mislead sessions.
- **Delete all upstream docs instead of archiving them:** Rejected because keeping frozen snapshots under `docs/archive/upstream/` preserves historical context (such as `terminal-perf.md`, `fleet-perf-gate.md`, and feature-wall asset sources) for selective upstream cherry-picks without cluttering active docs or breaking governance checks.
- **Continue bulk `git merge main` into `personal`:** Rejected because bulk merges reintroduce deleted/archived upstream docs and stripped features on every upstream sync; selective `git cherry-pick` keeps `personal` intentional and low-conflict.

## Consequences

- `docs/` holds one unified, current-state documentation tree for Orca Personal; [`docs/archive/upstream/README.md`](../../../../docs/archive/upstream/README.md) indexes the frozen upstream snapshot outside active gates.
- `check:governance` in [`package.json`](../../../../package.json) validates budgets, notes, links (excluding `docs/archive/**`), doc ownership, and brand isolation.
- Upstream syncs use `git cherry-pick` from `main` into `personal`, superseding the earlier `docs/personal/` split recorded in [2026-12-21-orca-personal-fork-identity-and-branch-model.md](../architecture/2026-12-21-orca-personal-fork-identity-and-branch-model.md).
