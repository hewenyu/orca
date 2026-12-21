# Orca Personal Architecture

Orca Personal (`hewenyu/orca`, branch `personal`) is a customized fork of `stablyai/orca` being shaped into a **two-layer dictator multi-agent IDE** for long-lived software projects.

## Current Baseline in Repository

- **Shipped on `personal`:** Isolated `Orca Personal` packaging/runtime identity (`com.hewenyu.orca.personal`, `orca-personal://`, `orca-personal` userData, `hewenyu/orca` updater feeds; see [Packaging and Sync](./packaging-and-sync.md)) and `dsh-osc` mechanical governance (`scripts/governance/`, `.agents/notes/`).
- **Inherited upstream runtime (pending Phase 1 slices):** The IDE shell, worktree/folder workspace management, local CLI/agent hosting, and local dispatch/callback plumbing are active. Upstream remote pairing, embedded browser, worker-to-worker chat, and nested orchestration (`src/shared/orchestration/workers/nested-worker-depth.ts`, default max depth `4`) remain in the tree until stripped by vertical slices tracked under [the proposed architecture note](../../.agents/notes/proposed/architecture/2026-12-21-two-layer-dictator-ide-and-phase1-strip.md).

## Confirmed Product Contract

### Shell Responsibility Boundary

The desktop shell owns four concerns:

1. **IDE shell and visual communication UI** (worktree isolation, local CLI/agent hosting, dispatch and callback views).
2. **Strict two-layer dictator orchestration** (Layer 1 Dictator → Layer 2 Workers).
3. **Agent slots and user preference notes** (multiple slots per harness, natural-language role preferences, single designated dictator).
4. **Create Mode and Dev Mode** (repo-local `.orca/` organization/workflow authoring, execution, and handoff-boundary hot modification).

Out of scope for the shell:

- **No built-in engineering gate engine or mandatory write-permission interceptor.** Engineering governance and quality gates (such as `hewenyu/dsh-osc`) run via each harness's skills and repository rules.
- **No model routing layer.** Underlying model credentials and provider configurations stay in each harness's own backend.

### Phase 1 Strip vs Keep

- **Strip:** Cross-machine remote pairing/dispatch, unconstrained worker-to-worker chat, multi-layer nested orchestration (Layer 2 → Layer 3+), and Embedded Browser.
- **Keep:** IDE shell and visual chat UI, Git worktree and folder workspace isolation, local CLI/agent hosting, and local task dispatch/callbacks.

### Strict Two-Layer Topology & Agent Slots

- **Layer 1 (Sole Dictator):** One designated slot (for example `agy`) acting as the human's sole primary entry point and sole global scheduler, connected directly to every Layer 2 slot.
- **Layer 2 (Frontline Workers):** All other dispatched slots (first-batch harnesses: `agy`, `Claude Code`, `Codex`). Multiple independent slots per harness carry launch config/model label and a natural-language **user preference note**.
- **Topology invariants:** No Layer 3 spawning by Layer 2; no peer-to-peer Layer 2 chat.

### Create Mode, Dev Mode, and Hot Modification

- **Create Mode:** Exploratory communication, dynamic execution, and authoring/updating `<target-repo>/.orca/` using target repo state and slot preference notes.
- **Dev Mode:** Executes `<target-repo>/.orca/` under continuous dictator supervision; the dictator reviews each Layer 2 deliverable before dispatching the next step.
- **Mid-run hot modification:** Switching to Create Mode during Dev Mode updates `.orca/` without force-killing active Layer 2 workers; changes take effect on the next handoff after the active worker returns to the dictator.

## Repository Collaboration Loop

Development uses `agy` for implementation and coordination paired with a dispatched `Codex` worker for read-only adversarial audit before commits/merges to `personal`. See [Agent Notes](../../.agents/notes/README.md).
