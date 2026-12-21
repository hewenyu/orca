# Orca Personal Architecture

Orca Personal (`hewenyu/orca`, branch `personal`) is a customized fork of `stablyai/orca` focused on a **strict two-layer dictator multi-agent IDE** for long-lived software projects.

## Shell Responsibility Boundary

The desktop shell owns four concerns:

1. **IDE shell and visual communication UI** (Git worktree and folder workspace isolation, local CLI/agent hosting, dispatch and callback views).
2. **Strict two-layer dictator orchestration** (Layer 1 Sole Dictator → Layer 2 Frontline Workers).
3. **Agent slots and user preference notes** (multiple slots per harness across `agy`, `Claude Code`, and `Codex`; single designated dictator).
4. **Create Mode and Dev Mode** (repo-local `.orca/orchestration.json` authoring, dictator-supervised execution, and handoff-boundary hot modification).

Out of scope for the shell:

- **No built-in engineering gate engine or mandatory write-permission interceptor.** Engineering governance and quality gates (such as `hewenyu/dsh-osc`) run via each harness's skills and target-repo scripts.
- **No model routing layer.** Underlying model credentials and provider configurations remain in each harness's own backend.

## Phase 1 Stripped Surfaces (`src/shared/personal/phase1-surface-policy.ts`)

Enforced across main-process RPC, orchestration dispatch, and renderer UI:

- **Cross-machine remote pairing and remote dispatch (`--on <server>`):** Refused with `phase1_surface_disabled` in `orchestration-dispatch-routing.ts`, `worker-start-method.ts`, and `pairing.ts`; remote-host/mobile settings pages and status-bar SSH segments are hidden.
- **Worker-to-worker free chat:** Refused with `two_layer_topology_violation` in `two-layer-topology-policy.ts`, `send-methods.ts`, and `reply-access.ts`.
- **Multi-layer nested orchestration (Layer 3+):** `nested-worker-depth.ts` hard-locks `STRICT_TWO_LAYER_MAX_DEPTH = 1`; `worker-start-authority.ts`, `runs.ts` (`runCreate`/`runUse`), and `reply-access.ts` refuse Layer 2 spawning or Run creation; `OrchestrationHostWorkerSettings.tsx` locks depth to `1`.
- **Embedded Browser:** `client-creation-action-policy.ts` hides `managed-browser` and `mobile-emulator` and refuses materialization; `browser-tab-lifecycle-rpc-methods.ts` refuses `browser.tabCreate` and `browser.openUrl`; `settings-pages.ts` hides browser settings.

## First-Batch Harnesses and Agent Slots (`src/shared/personal/agent-slots.ts`)

- Supported first-batch harnesses: `agy` (`antigravity`), `claude` (Claude Code), and `codex` (Codex).
- Multiple independent **Agent Slots** per harness are persisted in `GlobalSettings.personalAgentSlots`, sanitized on write by `normalizeAgentSlots()` in `settings-update.ts`, and managed in `PersonalAgentSlotsSection.tsx`.
- Each slot stores `id`, `name`, `harness`, optional `launchConfig` (`modelLabel`, `profileName`, `extraArgs`), free-text `preferenceNote`, and `isDictator` (enforced invariant: at most one Layer 1 Dictator).

## Create Mode, Dev Mode, and Hot Modification

- **Repo-local `.orca/orchestration.json` (`src/shared/personal/repo-orchestration-config.ts`):** Versioned (`schemaVersion: 1`, monotonic `revision`) file storing `dictatorSlotId`, Layer 2 `workerBindings`, and ordered `workflow` batons with per-step `dictatorAcceptanceCriteria`.
- **Mode & hot-modify state machine (`src/shared/personal/personal-mode-state.ts`, `src/main/personal/personal-orchestration-service.ts`):**
  - **Create Mode:** Exploratory work and authoring/updating `.orca/orchestration.json`; builds mode-aware Dictator prompts combining target repo state, slot preference notes, and `.orca/` config.
  - **Dev Mode:** Executes `.orca/orchestration.json` under continuous dictator review before each next-baton dispatch.
  - **Mid-run hot modification:** Switching to Create Mode and saving `.orca/orchestration.json` while a Layer 2 worker is in-flight sets `pendingHotReload = true` without killing the active worker; when `worker_done` returns in `send-methods.ts`, `personalOrchestrationService.notifyWorkerBatonReturned()` activates the new revision for the next baton.
- **UI & IPC:** `personal-orchestration-ipc.ts`, `personal-orchestration-bridge.ts` (`window.api.personal`), and `PersonalModeControlPanel.tsx` inside Settings → Orchestration.

## Repository Collaboration Loop

Development uses `agy` for implementation and coordination paired with a dispatched `Codex` worker for read-only adversarial audit before commits/merges to `personal`. See [Packaging and Sync](./packaging-and-sync.md) and [Agent Notes](../../.agents/notes/README.md).
