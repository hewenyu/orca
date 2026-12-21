# Orca Personal Architecture

Orca Personal (`hewenyu/orca`, branch `personal`) is a customized fork of `stablyai/orca` focused on a **two-layer dictator multi-agent IDE** for long-lived software projects.

## Shell Responsibility Boundary

The desktop shell owns four concerns:

1. **IDE shell and visual communication UI** (Git worktree and folder workspace isolation, local CLI/agent hosting, dispatch and callback views).
2. **Two-layer dictator orchestration** (Layer 1 Sole Dictator → Layer 2 Frontline Workers).
3. **Agent slots and user preference notes** (multiple slots per harness across `agy`, `Claude Code`, and `Codex`; single designated dictator).
4. **Create Mode and Dev Mode** (repo-local `.orca/orchestration.json` authoring, dictator-supervised execution, and handoff-boundary hot modification).

Out of scope for the shell:

- **No built-in engineering gate engine or mandatory write-permission interceptor.** Engineering governance and quality gates (such as `hewenyu/dsh-osc`) run via each harness's skills and target-repo scripts.
- **No model routing, AI provider account management, or MCP server management.** Credentials, model selection, and MCP server configuration stay directly inside each harness (`agy`, `Claude Code`, `Codex`).

## Two-Layer Topology Threat Model and Guarantees

Orca Personal is a single-user local IDE where the local runtime socket token is the process trust boundary. Two-layer topology checks are therefore a **coordination and consistency invariant for cooperative local agents**, not a cryptographic sandbox against a local process that deliberately strips environment variables or forges `--from` without attestation.

Within that local trust model, the runtime enforces:

- **Persistent Layer 2 worker identity (`dispatch-lookup.ts`):** `findDelegatedWorkerDispatchForIdentity` matches delegated Layer 2 workers across both active (`pending`, `dispatched`) and settled (`completed`, `failed`, `circuit_broken`) dispatches by `assignee_orca_session_id`, `assignee_handle`, and `assignee_pane_key` (with `process_incarnation` checks preventing false positives on recycled panes). A worker stays bound to Layer 2 even after sending `worker_done`.
- **Star-only messaging (`two-layer-topology-policy.ts`, `two-layer-mail-guard.ts`, `send-methods.ts`, `reply-access.ts`):** Layer 2 workers may message or reply only to their owning Layer 1 Dictator (including `orca_session_id:` session addresses). Guards resolve strictly from sender identity (never target `routing.dispatchId`), assert attested terminal handles, and still apply when `--from` is omitted on plain-mail replies.
- **No Orca-layer Layer 3 spawning (`nested-worker-depth.ts`, `worker-start-authority.ts`, `runs.ts`, `agent-launch.ts`):** `STRICT_TWO_LAYER_MAX_DEPTH = 1`; active and settled Layer 2 workers are refused from calling Orca's `workerStart`, `runCreate`, `runUse`, `agent.launch`, and `agent.launchReplay`. **Harness-native internal subagents are explicitly allowed:** each harness (`agy`, `Claude Code`, `Codex`) may freely use its own native internal subagents inside a single Layer 2 task as a black-box implementation while remaining solely responsible for its deliverable back to the Layer 1 Dictator.
- **No `agent.send` peer chat (`agent-conversation-send.ts`):** Layer 2 workers calling `orca agent send` are refused with `phase1_surface_disabled` (`PERSONAL_PHASE1_SURFACES.workerToWorkerChat === false`).

## Stripped Surfaces (`src/shared/personal/phase1-surface-policy.ts`)

Single source of truth across main RPC, CLI, and renderer UI:

- **Only three supported agents (`PERSONAL_SUPPORTED_TUI_AGENTS`):** `antigravity` (`agy`), `claude` (Claude Code), and `codex` (Codex). All other upstream agents are filtered out of catalogs, PATH detection, structured runtimes, CLI parsers, and UI pickers.
- **Cross-machine remote pairing and remote dispatch (`--on`, `onClient`):** Refused with `phase1_surface_disabled` in `orchestration-dispatch-routing.ts`, `worker-start-method.ts`, `send-methods.ts`, and `pairing.ts`; remote-host/mobile settings and status-bar SSH segments are hidden.
- **Embedded Browser:** Hidden and refused in `client-creation-action-policy.ts`, `browser-tab-lifecycle-rpc-methods.ts`, and `settings-pages.ts`.
- **AI Provider Account Management (`aiProviderAccounts: false`):** Settings page, status-bar quota/switchers, sign-in dialogs, quota polling, RPC/CLI account mutations, and managed account-env overrides are disabled. Each harness uses its own local credentials (`~/.claude`, `~/.codex`, local `agy`) while preserving Codex status hooks and `orcad` readiness.
- **MCP Server Management (`mcpManagement: false`):** Settings, Project Settings, composer `/mcp`, `mcpServers.*` RPCs, CLI specs, launch MCP injection, and background `startMcpAgentFileSync` are disabled; harness-native MCP tool/app rendering remains intact.

## Agent Slots and Create/Dev Dual Modes

- **Agent Slots and same-harness multi-instance decoupling (`src/shared/personal/agent-slots.ts`, `repo-orchestration-config.ts`):** Roles are decoupled from underlying harnesses/models rather than treating any harness as a global singleton. Multiple slots per harness (`agy`, `claude`, `codex`)—or even the same harness/model slot across Layer 1 Dictator and independent Layer 2 Worker roles (e.g., Layer 1 Dictator `agy` launching an independent Layer 2 Aesthetic `agy` instance)—run in completely isolated sessions, role contexts, and runtime states. Slots are persisted in `GlobalSettings.personalAgentSlots`, sanitized by `normalizeAgentSlots()`, and managed in `PersonalAgentSlotsSection.tsx`.
- **Repo-local `.orca/orchestration.json` (`src/shared/personal/repo-orchestration-config.ts`):** Versioned (`schemaVersion: 1`, monotonic `revision`) file storing `dictatorSlotId`, Layer 2 `workerBindings`, and ordered `workflow` batons with per-step `dictatorAcceptanceCriteria`.
- **Create Mode, Dev Mode, and handoff-boundary hot modification (`personal-mode-state.ts`, `personal-orchestration-service.ts`, `local-worker-start.ts`):** Switching to Create Mode and saving `.orca/orchestration.json` while a Layer 2 worker is in-flight queues `pendingHotReload = true` without killing the worker; `notifyWorkerBatonReturned()` activates the new revision when `worker_done` returns.

## Repository Collaboration Loop

Development uses `agy` for implementation and coordination paired with a dispatched `Codex` worker for read-only adversarial audit before commits/merges to `personal`. See [Packaging and Sync](./packaging-and-sync.md) and [Agent Notes](../../.agents/notes/README.md).
