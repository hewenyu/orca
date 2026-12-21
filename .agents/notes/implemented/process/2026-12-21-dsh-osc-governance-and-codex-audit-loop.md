# Agent Note: Adopt dsh-osc governance scripts and agy-plus-Codex audit loop, not ad-hoc prompt rules

Status: implemented

## Problem

Orca Personal is a long-lived fork that will strip upstream surfaces and build custom two-layer orchestration across many agent sessions. Relying on memory or an ever-growing root `AGENTS.md` leads to context bloat, lost rationale, re-proposed rejected designs, and unverified regressions.

## Decision

Adopt the zero-dependency governance scripts from `hewenyu/dsh-osc` under `scripts/governance/` (`verify-doc-budgets.mjs`, `verify-agent-notes.mjs`, `verify-md-links.mjs`, `ratchet-baseline.mjs`, `docs-context.mjs`) wired into `pnpm run check:governance` and `.github/workflows/governance.yml` (targeting `personal`). Maintain root `AGENTS.md` + `CLAUDE.md` (`@AGENTS.md`), `docs/AGENTS.md` + `docs/CLAUDE.md`, `scripts/governance/doc-budgets.manifest.json`, `scripts/governance/docs-ownership.manifest.json`, and `.agents/notes/`. Execute development with `agy` as builder/coordinator and a dispatched `Codex` worker as read-only adversarial auditor before merging PRs into `personal`.

## Alternatives considered

- **Rely solely on Orca's existing upstream lint/ratchet suite:** Rejected because upstream ratchets guard Orca's renderer/runtime invariants but do not enforce decision-note structure, rejected-alternative preservation, standing-doc word budgets, or `docs/personal/` ownership routing.
- **Full greenfield rewrite of root `AGENTS.md`:** Rejected because brownfield Orca development still depends on critical operational guardrails (`ORCA_BACKGROUND_LAUNCH=1`, `pnpm tc:*`, `pnpm check:changed`, renderer store rules, design system tokens).
- **Single-agent self-review without Codex audit:** Rejected because independent model auditing through Codex catches blind spots, packaging mismatches, and contract violations that the authoring session tends to rationalize away.

## Consequences

- Every non-trivial architectural or process change carries a verified note under `.agents/notes/` with `## Alternatives considered`.
- Standing docs stay bounded by `doc-budgets.manifest.json`; pre-existing upstream broken links outside `docs/personal/` are excluded explicitly (`docs/relay-region-correction/**`) instead of modifying unrelated upstream docs.
- Every significant slice incurs one Codex read-only audit pass before commit/PR merge to `personal`.
