# Agent Note: Strict two-layer dictator IDE with Phase 1 stripping and repo-local workflows, not unconstrained multi-hop swarm

Status: implemented

## Problem

Long-cycle multi-agent development suffers from information distortion when agents relay tasks across three or more layers or hold unconstrained side conversations. Meanwhile, carrying unused upstream features (remote cross-machine pairing, embedded browser, multi-hop nesting, arbitrary worker-to-worker chat) adds UI clutter, runtime complexity, and cognitive overhead for a single-machine dictator workflow.

## Decision

Orca Personal ships its core architecture across four enforced boundaries on `personal` (details in [`docs/architecture.md`](../../../../docs/architecture.md)):

1. **Strict Two-Layer Topology:** `STRICT_TWO_LAYER_MAX_DEPTH = 1` is locked across [`nested-worker-depth.ts`](../../../../src/shared/orchestration/workers/nested-worker-depth.ts), [`two-layer-topology-policy.ts`](../../../../src/shared/orchestration/topology/two-layer-topology-policy.ts), and orchestration RPC guards. Star communication restricts Layer 2 workers to messaging or replying only to their owning Layer 1 Dictator (rejecting peer workers, groups, bots, and other runs with `two_layer_topology_violation`). Follow-up hardening in [2026-12-21-topology-threat-model-and-minimal-surface-cut.md](./2026-12-21-topology-threat-model-and-minimal-surface-cut.md) extends this identity lock across settled dispatches, `agent.send`, `agent.launch`, and omitted-`--from` replies.
2. **Phase 1 Feature Stripping:** [`phase1-surface-policy.ts`](../../../../src/shared/personal/phase1-surface-policy.ts) disables cross-machine remote pairing/dispatch (`--on`, `pairing.createOffer`) and Embedded Browser at narrow RPC/UI boundary gates with explicit `phase1_surface_disabled` errors, preserving local worktrees, terminals, CLI hosting, and local dispatch/callbacks.
3. **First-Batch Harnesses & Agent Slots:** [`agent-slots.ts`](../../../../src/shared/personal/agent-slots.ts) supports multiple named Agent Slots across `agy` (`antigravity`), `claude` (Claude Code), and `codex` (Codex) in `GlobalSettings.personalAgentSlots`, each with optional launch config/model label, natural-language preference note, and a single-dictator invariant enforced by `normalizeAgentSlots()`.
4. **Create/Dev Dual Modes & Handoff-Boundary Hot Modification:** [`repo-orchestration-config.ts`](../../../../src/shared/personal/repo-orchestration-config.ts), [`personal-mode-state.ts`](../../../../src/shared/personal/personal-mode-state.ts), and [`personal-orchestration-service.ts`](../../../../src/main/personal/personal-orchestration-service.ts) persist versioned repo-local team organization and workflow in `<target-repo>/.orca/orchestration.json` (`schemaVersion: 1`, monotonic `revision`). Mid-run saves while Dev Mode workers are in flight set `pendingHotReload = true` without killing running workers; the new revision activates automatically once all in-flight workers in the current wave drain (see [2026-12-21-topology-threat-model-and-minimal-surface-cut.md](./2026-12-21-topology-threat-model-and-minimal-surface-cut.md)).

## Alternatives considered

- **Allow multi-layer sub-orchestration (Layer 2 spawning Layer 3):** Rejected because every extra relay hop degrades requirement fidelity and obscures acceptance accountability.
- **Allow peer-to-peer worker chat:** Rejected because side conversations diverge from the dictator's global state and leak unreviewed decisions into code.
- **Embed a built-in engineering gate engine and model router inside the IDE shell:** Rejected because quality gates (`dsh-osc`) belong in each harness's skills and target-repo scripts, and model routing belongs in each harness's native backend; duplicating either in the IDE creates tight coupling and maintenance drag.
- **Delete every upstream browser and remote-host source directory outright in Phase 1:** Rejected because deep upstream module coupling across Electron webviews and runtime schemas would create large merge conflicts during `upstream/main` syncs; narrow RPC/UI/policy boundary fences achieve full behavioral stripping while keeping upstream syncs tractable.
- **Force-kill running Layer 2 workers on mid-run workflow edits:** Rejected because aborting in-flight work wastes tokens and leaves partial edits; activating the updated `.orca/orchestration.json` revision on the wave-drain handoff boundary preserves clean checkpoints.
- **Store per-project org/workflow exclusively in global IDE `userData`:** Rejected because keeping `.orca/orchestration.json` inside the target repository lets organization and workflow evolve in Git alongside the codebase.

## Consequences

- Layer 2 workers cannot spawn Orca Layer 3 sub-workers, hijack/create Runs, or message peer workers/groups/bots.
- Remote pairing/dispatch (`--on`) and Embedded Browser are unreachable from UI and main-process RPC boundaries.
- Users configure multi-slot rosters for `agy`, `Claude Code`, and `Codex` with natural-language preference notes and one sole Dictator, and author or hot-modify `<repo>/.orca/orchestration.json` safely mid-run.
- Upstream cherry-picks touch minimal boundary hooks instead of hundreds of deleted upstream files.
