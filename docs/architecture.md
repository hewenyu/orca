# Sunshine Architecture

Sunshine (`hewenyu/orca`, branch `personal`) is a customized fork of `stablyai/orca` focused on a **two-layer dictator multi-agent IDE** for long-lived software repositories.

## Shell Responsibility Boundary

The desktop shell owns four areas:

1. **IDE shell and visual communication UI:** Git worktree and folder workspace isolation, local CLI and agent hosting, and dispatch/callback views.
2. **Two-layer dictator orchestration:** Layer 1 Sole Dictator to Layer 2 Frontline Workers.
3. **Agent Slots and user preference notes:** Multiple slots per harness across `agy`, `Claude Code`, and `Codex`, with one designated dictator.
4. **Create Mode and Dev Mode:** Repo-local `.orca/orchestration.json` authoring, dictator-supervised execution, and handoff-boundary hot modification.

Out of scope for the shell:

- **No built-in engineering gate engine or mandatory write-permission interceptor.** Engineering governance and quality gates (such as `hewenyu/dsh-osc`) run via harness skills and target-repo scripts.
- **No model routing, AI provider account management, or MCP server management.** Credentials, model selection, and MCP server configuration stay inside each local harness (`agy`, `Claude Code`, `Codex`).

## Two-Layer Topology Threat Model and Guarantees

Sunshine is a single-user local IDE where the local runtime socket token is the process trust boundary. Two-layer topology checks enforce a **coordination and consistency invariant for cooperative local agents**. They are not a cryptographic sandbox against a local process that strips environment variables or forges `--from` without attestation.

Within this local trust model, the runtime enforces four rules:

- **Persistent Layer 2 worker identity ([`dispatch-lookup.ts`](../src/main/runtime/orchestration/db/dispatch-context/dispatch-lookup.ts)):** `findDelegatedWorkerDispatchForIdentity` matches delegated Layer 2 workers across active (`pending`, `dispatched`) and settled (`completed`, `failed`, `circuit_broken`) dispatches by `assignee_orca_session_id`, `assignee_handle`, and `assignee_pane_key`. `process_incarnation` checks block false positives on recycled panes. A worker stays bound to Layer 2 after sending `worker_done`.
- **Star-only messaging ([`two-layer-topology-policy.ts`](../src/shared/orchestration/topology/two-layer-topology-policy.ts), [`two-layer-mail-guard.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/two-layer-mail-guard.ts), [`send-methods.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/send-methods.ts), [`reply-access.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/reply-access.ts)):** Layer 2 workers may message or reply only to their owning Layer 1 Dictator, including `orca_session_id:` session addresses. Guards resolve strictly from sender identity (never target `routing.dispatchId`), verify attested terminal handles, and still apply when `--from` is omitted on plain-mail replies.
- **No Sunshine-layer Layer 3 spawning ([`nested-worker-depth.ts`](../src/shared/orchestration/workers/nested-worker-depth.ts), [`worker-start-authority.ts`](../src/main/runtime/rpc/methods/orchestration/worker/start/admission/worker-start-authority.ts), [`runs.ts`](../src/main/runtime/rpc/methods/orchestration/runs/runs.ts), [`agent-launch.ts`](../src/main/runtime/rpc/methods/agent-launch/agent-launch.ts)):** `STRICT_TWO_LAYER_MAX_DEPTH = 1`. Active and settled Layer 2 workers are refused from calling Sunshine's `workerStart`, `runCreate`, `runUse`, `agent.launch`, `agent.launchReplay`, `automation.*`, `terminal.create`/`split`, `worktree.create` (with `startupAgent`), `agentSession.create`/`ensure`, and `bots.*` kickoff methods. **Harness-native internal subagents are allowed:** `agy`, `Claude Code`, and `Codex` may run their own native internal subagents inside a single Layer 2 task and remain accountable to the Layer 1 Dictator.
- **No `agent.send` peer chat ([`agent-conversation-send.ts`](../src/main/runtime/agent-conversations/agent-conversation-send.ts)):** Layer 2 workers calling `sunshine agent send` are refused with `phase1_surface_disabled` (`PERSONAL_PHASE1_SURFACES.workerToWorkerChat === false`). `terminal.send` and `agentSession.send` from Layer 2 workers are refused with `two_layer_topology_violation`.

## Disabled Upstream Features

[`phase1-surface-policy.ts`](../src/shared/personal/phase1-surface-policy.ts) is the single source of truth across main RPC, CLI, and renderer UI:

- **Three supported agents (`PERSONAL_SUPPORTED_TUI_AGENTS`):** `antigravity` (`agy`), `claude` (Claude Code), and `codex` (Codex). Other upstream agents are filtered out of catalogs, PATH detection, structured runtimes, CLI parsers, and UI pickers.
- **Cross-machine remote pairing and remote dispatch (`--on`, `onClient`):** Refused with `phase1_surface_disabled` in [`orchestration-dispatch-routing.ts`](../src/main/runtime/rpc/orchestration/orchestration-dispatch-routing.ts), [`worker-start-method.ts`](../src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts), [`send-methods.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/send-methods.ts), [`ask-methods.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/ask-methods.ts), and [`pairing.ts`](../src/main/runtime/rpc/methods/pairing/pairing.ts). Remote-host/mobile settings and status-bar SSH segments stay hidden.
- **Embedded Browser:** Hidden and refused in [`client-creation-action-policy.ts`](../src/renderer/src/lib/workspace/creation/surface-policy/client-creation-action-policy.ts), [`browser-tab-lifecycle-rpc-methods.ts`](../src/main/runtime/rpc/methods/browser/browser-tab-lifecycle-rpc-methods.ts), and [`settings-pages.ts`](../src/renderer/src/components/settings/navigation/settings-pages.ts).
- **AI Provider Account Management (`aiProviderAccounts: false`):** Settings page, status-bar quota switchers, sign-in dialogs, quota polling, `RateLimitService.attach` background polling, RPC/CLI account mutations, and managed account-env overrides are disabled. Each harness uses its own local credentials (`~/.claude`, `~/.codex`, local `agy`), while Codex status hooks and `orcad` readiness remain intact.
- **MCP Server Management (`mcpManagement: false`):** Settings, Project Settings, composer `/mcp`, `mcpServers.*` RPCs, CLI specs, launch MCP injection, and background `startMcpAgentFileSync` are disabled. Harness-native MCP tool and app rendering remains intact.
- **Cloud Account and Cloud Sharing (`orcaCloudAccount: false`):** Cloud sign-in, MDM team capability/policy refresh, connector cloud, shared artifacts, and cloud skill sharing are disabled across startup, IPC (`orcaProfiles:*`, `skills:*`), RPC (`orcaAccount.*`, `artifacts.*`, `skills.share`), CLI (`sunshine auth`, `sunshine artifacts`, `sunshine skills share`), and renderer UI.
- **OS Keychain Integration (`osKeychainIntegration: false`):** Startup disables Electron/Chromium OS keychain prompts (`--use-mock-keychain` on macOS, `--password-store=basic` on Linux) and skips startup `scheduleSecretProtectionGapReport` probes; all workspace, session, and orchestration state persists locally in SQLite and JSON.

## Agent Slots and Create/Dev Dual Modes

- **Agent Slots and same-harness multi-instance decoupling ([`agent-slots.ts`](../src/shared/personal/agent-slots.ts), [`repo-orchestration-config.ts`](../src/shared/personal/repo-orchestration-config.ts)):** Roles are decoupled from harnesses and models; no harness acts as a global singleton. Each harness (`agy`, `claude`, `codex`) supports multiple named slots, and the same harness or slot can back both Layer 1 Dictator and independent Layer 2 Worker roles concurrently (for example, Layer 1 Dictator `agy` launching an independent Layer 2 Aesthetic `agy` worker). Each instance runs in an isolated session, role context, and runtime state. `GlobalSettings.personalAgentSlots` persists slots, `normalizeAgentSlots()` sanitizes them, and [`PersonalAgentSlotsSection.tsx`](../src/renderer/src/components/settings/orchestration/PersonalAgentSlotsSection.tsx) manages them in UI.
- **Repo-local `.orca/orchestration.json` ([`repo-orchestration-config.ts`](../src/shared/personal/repo-orchestration-config.ts)):** Versioned (`schemaVersion: 1`, monotonic `revision`) file storing `dictatorSlotId`, Layer 2 `workerBindings`, and ordered `workflow` batons with per-step `dictatorAcceptanceCriteria`.
- **Create Mode, Dev Mode, and handoff-boundary hot modification ([`personal-mode-state.ts`](../src/shared/personal/personal-mode-state.ts), [`personal-orchestration-service.ts`](../src/main/personal/personal-orchestration-service.ts), [`local-worker-start.ts`](../src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts)):** Saving `.orca/orchestration.json` in Create Mode while Layer 2 workers are in flight sets `pendingHotReload = true` without killing running workers. `notifyWorkerBatonReturned()` removes each completed dispatch from `inFlightWorkerDispatchIds`, and `completeWorkerBatonReturn()` activates the new revision once all in-flight workers in the current wave finish.

## Related Documentation

- Standing orders and the `agy` + `Codex` audit loop: [`AGENTS.md`](../AGENTS.md)
- Fork identity, CLI launcher contract, and upstream sync: [`docs/packaging-and-sync.md`](./packaging-and-sync.md)
- Architectural rationale and rejected alternatives: [`.agents/notes/README.md`](../.agents/notes/README.md)
