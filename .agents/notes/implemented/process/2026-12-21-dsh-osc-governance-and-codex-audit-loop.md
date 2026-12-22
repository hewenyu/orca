# Agent Note: Adopt dsh-osc governance scripts and agy-plus-Codex audit loop, not ad-hoc prompt rules

Status: implemented

## Problem

Orca Personal is a long-lived fork that disables unused upstream features and builds custom two-layer orchestration across many agent sessions. Relying on memory or an ever-growing root `AGENTS.md` leads to context bloat, lost rationale, re-proposed rejected designs, and unverified regressions.

## Decision

The repository vendors zero-dependency governance scripts from `hewenyu/dsh-osc` under `scripts/governance/`, wired into `check:governance` in [`package.json`](../../../../package.json) and `.github/workflows/governance.yml` (targeting `personal`). Standing instructions live in root [`AGENTS.md`](../../../../AGENTS.md) (`CLAUDE.md` imports `@AGENTS.md`) and [`docs/AGENTS.md`](../../../../docs/AGENTS.md), bounded by [`doc-budgets.manifest.json`](../../../../scripts/governance/doc-budgets.manifest.json), routed by [`docs-ownership.manifest.json`](../../../../scripts/governance/docs-ownership.manifest.json), and paired with [`.agents/notes/README.md`](../../README.md). Development runs with `agy` as builder/coordinator and a dispatched read-only `Codex` worker auditing non-trivial slices before commit or merge into `personal`.

## Alternatives considered

- **Rely solely on Orca's existing upstream lint/ratchet suite:** Rejected because upstream ratchets guard Orca's renderer/runtime invariants but do not enforce decision-note structure, rejected-alternative preservation, standing-doc word budgets, or Orca Personal doc ownership routing.
- **Full greenfield rewrite of root `AGENTS.md`:** Rejected because brownfield Orca development still depends on critical operational guardrails (`ORCA_BACKGROUND_LAUNCH=1`, `pnpm tc:*`, `pnpm check:changed`, renderer store rules, design system tokens).
- **Single-agent self-review without Codex audit:** Rejected because independent model auditing through Codex catches blind spots, packaging mismatches, and contract violations that the authoring session tends to rationalize away.

## Consequences

- Every non-trivial architectural or process change carries a verified note under `.agents/notes/` with `## Alternatives considered`.
- Standing docs stay bounded by [`doc-budgets.manifest.json`](../../../../scripts/governance/doc-budgets.manifest.json); archived upstream docs under `docs/archive/**` are excluded from link checks while active Orca Personal docs live under unified `docs/` (see [2026-12-22-dsh-osc-doc-consolidation-and-unslop.md](./2026-12-22-dsh-osc-doc-consolidation-and-unslop.md)).
- Every significant slice undergoes one Codex read-only audit pass before commit or PR merge to `personal`.
