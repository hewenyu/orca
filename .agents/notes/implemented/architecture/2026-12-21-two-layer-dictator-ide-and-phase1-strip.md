# Agent Note: Strict two-layer dictator IDE with Phase 1 stripping and repo-local workflows, not unconstrained multi-hop swarm

Status: implemented

## Problem

Long-cycle multi-agent development suffers from information distortion when agents relay tasks across three or more layers or hold unconstrained side conversations. Meanwhile, carrying unused Orca surfaces (remote cross-machine pairing, embedded browser, multi-hop nesting, arbitrary worker-to-worker chat) adds UI clutter, runtime complexity, and cognitive overhead for a single-machine dictator workflow.

## Decision

Implement Orca Personal's core architecture across four enforced seams on `personal`:

1. **Strict Two-Layer Topology (`src/shared/orchestration/workers/nested-worker-depth.ts`, `src/shared/orchestration/topology/two-layer-topology-policy.ts`):** Hard-lock `STRICT_TWO_LAYER_MAX_DEPTH = 1` across `resolveNestedWorkerMaxDepth()`, `worker-start-authority.ts`, `runs.ts` (`runCreate`/`runUse`), `reply-access.ts`, and `OrchestrationHostWorkerSettings.tsx`. Enforce star communication in `send-methods.ts` and `reply-access.ts` so active Layer 2 workers may message or reply only to their owning Layer 1 Dictator (rejecting `dispatch:*`, `@group`, `bot:*`, other runs, and peer handles with `two_layer_topology_violation`).
2. **Phase 1 Surface Stripping (`src/shared/personal/phase1-surface-policy.ts`):** Disable cross-machine remote pairing/dispatch (`--on <server>`, `pairing.createOffer`) and Embedded Browser (`browser.tabCreate`, `browser.openUrl`, `client-creation-action-policy.ts`, `settings-pages.ts`, `StatusBarSurface.tsx`) via narrow boundary gates with explicit `phase1_surface_disabled` errors, preserving local worktrees, terminals, CLI hosting, and local dispatch/callbacks.
3. **First-Batch Harnesses & Agent Slots (`src/shared/personal/agent-slots.ts`, `PersonalAgentSlotsSection.tsx`):** Support multiple named Agent Slots across `agy` (`antigravity`), `claude` (Claude Code), and `codex` (Codex) persisted in `GlobalSettings.personalAgentSlots`, each with optional launch config/model label, natural-language user preference note, and a single-dictator invariant enforced by `normalizeAgentSlots()`.
4. **Create/Dev Dual Modes & Handoff-Boundary Hot Modification (`src/shared/personal/repo-orchestration-config.ts`, `src/shared/personal/personal-mode-state.ts`, `src/main/personal/personal-orchestration-service.ts`, `PersonalModeControlPanel.tsx`):** Persist versioned repo-local two-layer organization and workflow in `<target-repo>/.orca/orchestration.json` (`schemaVersion: 1`, monotonic `revision`). Mid-run saves during an active Dev Mode baton set `pendingHotReload = true` without killing the running Layer 2 worker; `send-methods.ts` triggers `notifyWorkerBatonReturned()` on `worker_done` so the updated revision activates automatically for the next baton.

## Alternatives considered

- **Allow multi-layer sub-orchestration (Layer 2 spawning Layer 3):** Rejected because every extra relay hop degrades requirement fidelity and obscures acceptance accountability.
- **Allow peer-to-peer worker chat:** Rejected because side conversations diverge from the dictator's global state and leak unreviewed decisions into code.
- **Embed a built-in engineering gate engine and model router inside the IDE shell:** Rejected because quality gates (`dsh-osc`) belong in each harness's skills and target-repo scripts, and model routing belongs in each harness's native backend; duplicating either in the IDE creates tight coupling and maintenance drag.
- **Delete every upstream browser and remote-host source directory outright in Phase 1:** Rejected because deep upstream module coupling across Electron webviews and runtime schemas would create massive conflict surfaces during `upstream/main` merges; narrow RPC/UI/policy boundary fences achieve full behavioral stripping while keeping upstream syncs tractable.
- **Force-kill running Layer 2 workers on mid-run workflow edits:** Rejected because aborting in-flight work wastes tokens and leaves partial edits; activating the updated `.orca/orchestration.json` revision on the `worker_done` handoff boundary preserves clean checkpoints.
- **Store per-project org/workflow exclusively in global IDE `userData`:** Rejected because keeping `.orca/orchestration.json` inside the target repository lets organization and workflow evolve in Git alongside the codebase.

## Consequences

- Layer 2 workers cannot spawn Layer 3 sub-workers, hijack/create Runs, or message peer workers/groups/bots.
- Remote pairing/dispatch (`--on`) and Embedded Browser are unreachable from UI and main-process RPC boundaries.
- Users configure arbitrary multi-slot rosters for `agy`, `Claude Code`, and `Codex` with natural-language preference notes and one sole Dictator, and author/hot-modify `<repo>/.orca/orchestration.json` safely mid-run.
- Upstream merges touch minimal boundary hooks instead of hundreds of deleted upstream files.
