# Agent Note: Strict two-layer dictator IDE with Phase 1 stripping and repo-local workflows, not unconstrained multi-hop swarm

Status: proposed

## Problem

Long-cycle multi-agent development suffers from information distortion when agents relay tasks across three or more layers or hold unconstrained side conversations. Meanwhile, carrying unused Orca surfaces (remote cross-machine pairing, embedded browser, multi-hop nesting, arbitrary worker-to-worker chat) adds UI clutter, runtime complexity, and cognitive overhead for a single-machine dictator workflow.

## Proposal

Evolve Orca Personal across bounded vertical slices on the `personal` branch:

1. **Phase 1 Surface Stripping:** Remove or disable (a) cross-machine remote pairing and remote dispatch, (b) worker-to-worker free chat, (c) multi-layer nested orchestration (forbid Layer 2 from spawning Layer 3+), and (d) Embedded Browser, while retaining IDE shell, visual chat UI, Git worktree & folder workspace isolation, local CLI/agent hosting, and local dispatch/callbacks.
2. **Agent Slots & First-Batch Harnesses:** Support `agy`, `Claude Code`, and `Codex` as first-batch harnesses, allowing multiple named **Agent Slots** per harness. Each slot stores its harness/launch config, a natural-language **user preference note**, and an optional sole **Dictator** flag.
3. **Strict Two-Layer Topology:** Enforce in orchestration/runtime dispatch that only the designated Layer 1 Dictator can dispatch Layer 2 Workers, Layer 2 cannot dispatch child workers, and Layer 2 cannot message peer Layer 2 workers.
4. **Create Mode & Dev Mode with `.orca/`:**
   - **Create Mode:** Dictator combines target repo state and slot preference notes to coordinate workers and author/update the repo's `.orca/` two-layer org and workflow definition.
   - **Dev Mode:** Reads target repo `.orca/` and enforces dictator review of each worker's deliverable before dispatching the next step; human intervenes on final close-out or blockers.
   - **Hot Modification:** Switching to Create Mode mid-run edits `.orca/` without killing active Layer 2 workers; the new config takes effect on the next handoff after the active worker returns to the dictator.

## Alternatives considered

- **Allow multi-layer sub-orchestration (Layer 2 spawning Layer 3):** Rejected because every extra relay hop degrades requirement fidelity and obscures acceptance accountability.
- **Allow peer-to-peer worker chat:** Rejected because side conversations diverge from the dictator's global state and leak unreviewed decisions into code.
- **Embed a built-in engineering gate engine and model router inside the IDE shell:** Rejected because quality gates (`dsh-osc`) belong in each harness's skills and target-repo scripts, and model routing belongs in each harness's native backend; duplicating either in the IDE creates tight coupling and constant maintenance drag.
- **Force-kill running Layer 2 workers on mid-run workflow edits:** Rejected because aborting in-flight work wastes tokens and leaves partial edits; applying changes at the next handoff boundary preserves clean checkpoints.
- **Store per-project org/workflow exclusively in global IDE `userData`:** Rejected because keeping `.orca/` inside the target repository lets organization and workflow evolve in Git alongside the codebase.

## Acceptance criteria

- Remote pairing, embedded browser, worker-to-worker chat, and Layer 2 → Layer 3 dispatch are unreachable in both UI and runtime dispatch paths.
- Users can create multiple slots for `agy`, `Claude Code`, and `Codex` with preference notes and designate one sole Dictator.
- Orchestration rejects any Layer 2 → Layer 3 spawn or Layer 2 ↔ Layer 2 messaging with explicit errors.
- Create Mode persists valid org/workflow definitions into `<target-repo>/.orca/`, Dev Mode executes them with mandatory dictator review per step, and mid-run edits apply on the next handoff without killing active workers.

## Risks

- Deep upstream coupling in Orca's browser and remote-host modules may require incremental seam removal to avoid breaking local worktree, terminal, and orchestration runtime paths.
- Upstream merges from `stablyai/orca` may touch stripped modules; stripping through narrow boundary switches/feature modules where practical reduces merge conflict blast radius.
