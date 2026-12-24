# Sunshine Architecture

Sunshine (`hewenyu/orca`, branch `personal`) is a customized fork of `stablyai/orca` focused on a **two-layer multi-agent IDE** (one **Layer 1 Leader** coordinating multiple **Layer 2 Frontline Workers**) for long-lived software repositories.

## Shell Responsibility Boundary

The desktop shell owns four areas:

1. **IDE shell and visual communication UI:** Git worktree and folder workspace isolation, local CLI and agent hosting, and dispatch/callback views.
2. **Two-layer orchestration:** One **Layer 1 Leader** delegating to multiple **Layer 2 Frontline Workers**.
3. **Agent Slots and team rosters:** Global default slots and per-project `.orca/orchestration.json` overrides across `agy`, `Claude Code`, and `Codex`, with strictly one Leader and multiple Frontline Workers.
4. **Create Mode and Dev Mode:** Repo-local `.orca/orchestration.json` authoring, Leader-supervised execution, and handoff-boundary hot modification.

Out of scope for the shell:

- **No built-in engineering gate engine or mandatory write-permission interceptor.** Engineering governance and quality gates (such as `hewenyu/dsh-osc`) run via harness skills and target-repo scripts.
- **No AI provider account management, model routing/billing, or MCP server management.** Credentials and MCP servers stay inside each local harness (`agy`, `Claude Code`, `Codex`); slot `launchConfig.model` is an optional CLI pass-through (empty falls back to the harness default).

## Two-Layer Topology Threat Model and Guarantees

Sunshine is a single-user local IDE where the local runtime socket token is the process trust boundary. Two-layer topology checks enforce a **coordination and consistency invariant for cooperative local agents**, not a cryptographic sandbox against a process that strips environment variables or forges `--from` without attestation.

Within this local trust model, the runtime enforces four rules:

- **Persistent Layer 2 worker identity ([`dispatch-lookup.ts`](../src/main/runtime/orchestration/db/dispatch-context/dispatch-lookup.ts)):** `findDelegatedWorkerDispatchForIdentity` matches delegated Layer 2 workers across active (`pending`, `dispatched`) and settled (`completed`, `failed`, `circuit_broken`) dispatches by `assignee_orca_session_id`, `assignee_handle`, and `assignee_pane_key`. `process_incarnation` checks block false positives on recycled panes. A worker stays bound to Layer 2 after `worker_done`.
- **Star-only messaging ([`two-layer-topology-policy.ts`](../src/shared/orchestration/topology/two-layer-topology-policy.ts), [`two-layer-mail-guard.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/two-layer-mail-guard.ts), [`send-methods.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/send-methods.ts), [`reply-access.ts`](../src/main/runtime/rpc/methods/orchestration/messaging/reply-access.ts)):** Layer 2 workers may message or reply only to their owning Layer 1 Leader, including `orca_session_id:` addresses. Guards resolve strictly from sender identity (never target `routing.dispatchId`), verify attested terminal handles, and still apply when `--from` is omitted on plain-mail replies.
- **No Sunshine-layer Layer 3 spawning ([`nested-worker-depth.ts`](../src/shared/orchestration/workers/nested-worker-depth.ts), [`worker-start-authority.ts`](../src/main/runtime/rpc/methods/orchestration/worker/start/admission/worker-start-authority.ts), [`runs.ts`](../src/main/runtime/rpc/methods/orchestration/runs/runs.ts), [`agent-launch.ts`](../src/main/runtime/rpc/methods/agent-launch/agent-launch.ts)):** `STRICT_TWO_LAYER_MAX_DEPTH = 1`. Active and settled Layer 2 workers are refused from calling Sunshine's `workerStart`, `runCreate`, `runUse`, `agent.launch`, `agent.launchReplay`, `automation.*`, `terminal.create`/`split`, `worktree.create` (with `startupAgent`), `agentSession.create`/`ensure`, and `bots.*` kickoff methods. **Harness-native internal subagents are allowed:** `agy`, `Claude Code`, and `Codex` may run their own native internal subagents inside a single Layer 2 task and remain accountable to the Layer 1 Leader.
- **No `agent.send` peer chat ([`agent-conversation-send.ts`](../src/main/runtime/agent-conversations/agent-conversation-send.ts)):** Layer 2 workers calling `sunshine agent send` are refused with `phase1_surface_disabled` (`PERSONAL_PHASE1_SURFACES.workerToWorkerChat === false`). `terminal.send` and `agentSession.send` from Layer 2 workers are refused with `two_layer_topology_violation`.

## Disabled Upstream Features

[`phase1-surface-policy.ts`](../src/shared/personal/phase1-surface-policy.ts) is the single source of truth across main RPC, CLI ([`phase1-stripped-cli-commands.ts`](../src/cli/arguments/phase1-stripped-cli-commands.ts)), and renderer UI:

- **Three supported agents (`PERSONAL_SUPPORTED_TUI_AGENTS`):** `antigravity` (`agy`), `claude` (Claude Code), and `codex` (Codex). Other upstream agents are filtered out of catalogs, PATH detection, structured runtimes, CLI parsers, and UI pickers. Hook Server ingest and spool replay ([`server-ingest-normalization.ts`](../src/main/agent-hooks/server/server-ingest-normalization.ts)) filter to these 3 agents while preserving `agy` native `/swarm` internal subagent tracking.
- **Cross-machine remote pairing and dispatch (`remotePairingAndDispatch: false`):** Refused with `phase1_surface_disabled` across `--on` / `onClient` routing, `pairing.*`, `ssh.*`, `serve`/`host`/`pair`/`environment` CLI, and mobile/remote UI.
- **Embedded Browser (`embeddedBrowser: false`):** Hidden and refused across workspace creation, `browser.*` / `emulator.*` RPCs, `browser`/`emulator`/`open-url` CLI, and settings.
- **AI Provider Account Management (`aiProviderAccounts: false`):** Settings, status-bar quota switchers, sign-in dialogs, `RateLimitService.attach` polling, RPC/CLI account mutations, and managed account-env overrides are disabled. Each harness uses its own local credentials (`~/.claude`, `~/.codex`, local `agy`).
- **MCP Server Management (`mcpManagement: false`):** Settings, Project Settings, composer `/mcp`, `mcpServers.*` RPCs, `mcp` CLI, launch MCP injection, and `startMcpAgentFileSync` are disabled; harness-native MCP rendering stays intact.
- **Cloud Account and Sharing (`orcaCloudAccount: false`):** Cloud sign-in, MDM capability/policy refresh, connector cloud, shared artifacts, and cloud skill sharing are disabled across startup, IPC, RPC, CLI (`auth`, `artifacts`, `skills share`), and UI.
- **OS Keychain Integration (`osKeychainIntegration: false`):** Startup passes `--use-mock-keychain` (macOS) / `--password-store=basic` (Linux) and skips `scheduleSecretProtectionGapReport`; all state persists locally in SQLite and JSON.
- **Computer Use (`computerUse: false`):** Disabled across `computer.*` RPCs, permission IPC, `sunshine computer` CLI, onboarding/setup guide, settings, and macOS native builds.
- **Automations (`automations: false`):** Disabled across `AutomationService`, IPC, `automation.*` RPCs, `sunshine automations` CLI, sidebar/palette, and settings.
- **Bots, Bot Group Rooms, and External Connectors (`bots: false`):** Disabled across `bots.*` kickoff/RPCs, CLI, and UI; `src/main/{lark,telegram,composio,google,webhooks,external-conversations,connector-cloud,imessage,local-connectors}` and ~99% of `src/main/bots` are physically deleted.
- **Claude Agent Teams (`claudeAgentTeams: false`):** `claude-teams` / `agent-teams-tmux` CLI and tmux teammate pane spawning are disabled to preserve strict two-layer orchestration.
- **External Tasks, Plugins, Voice, Stats, Cloud Diagnostics, and Non-Code Media Viewers (`externalTaskIntegrations`, `plugins`, `voiceDictation`, `statsPage`, `telemetryAndCloudDiagnostics` all `false`):** Settings pages (`integrations`, `tasks`, `linear`, `plugins`, `voice`, `stats`, `privacy`), `TaskPage`, `orca-plugin-authoring`, `transcribe-cpp`, `heic-to`, and `pdfjs-dist` (`PdfViewer` + `packed-workers-pdf`) are removed; `.pdf`/`.heic` fall back cleanly to binary "Open with default app".
- **macOS-Only Physical Source Demolition:** `src/main/browser`, `src/renderer/src/components/browser-pane`, `src/main/pi`, 34 unused agent dirs, non-Antigravity ACP dialects, `src/main/{rate-limits,managed-server,ssh}`, and ~98% of `src/main/wsl` are physically deleted (keeping `src/main/acp` core + `antigravity` dialect, `claude`, `codex`, and minimal macOS pass-through shims).

## Agent Slots, Override Precedence, and Create/Dev Modes

- **Global Default + Per-Project Override Precedence ([`agent-slots.ts`](../src/shared/personal/agent-slots.ts), [`repo-orchestration-config.ts`](../src/shared/personal/repo-orchestration-config.ts)):** Roles are decoupled from harnesses and models; no harness is a global singleton, and the same harness can back both the Layer 1 Leader and independent Layer 2 Frontline Workers concurrently. `GlobalSettings.personalAgentSlots` stores the global default roster, normalized by `normalizeAgentSlots()` to enforce strictly 1 `leader` and N `worker` slots. Repo-local `.orca/orchestration.json` (`schemaVersion: 2`, monotonic `revision`, `slots[]`, optional `workflow[]`) overrides the global roster when present; when absent, `resolveEffectiveOrchestrationRoster()` falls back seamlessly to global defaults (legacy `schemaVersion: 1` files with `dictatorSlotId`/`workerBindings` upgrade in-memory via `upgradeLegacyV1RepoConfig()`). Each role may set an optional real `launchConfig.model` (omitted/empty falls back to the harness default).
- **Leader context injection, default Leader entry, and worker slot resolution ([`leader-session-instructions.ts`](../src/main/personal/leader-session-instructions.ts), [`leader-roster-brief.ts`](../src/shared/personal/leader-roster-brief.ts), [`worker-slot-launch.ts`](../src/main/personal/worker-slot-launch.ts)):** Structured Layer 1 Leader sessions automatically receive the effective team roster, each Frontline Worker's duties, and dispatch hints via `resolveLeaderSessionInstructions()` (Layer 2 workers never receive it). `resolveProjectDefaultLeaderLaunch()` computes the project's default Leader launch target (`harness`, `agent`, optional `model`/`profileName`/`extraArgs`). During `workerStart`, explicit `slotId` (`WorkerStartParams.slotId`) resolves `agent` and optional `model` from the effective roster via `resolveLocalWorkerSlotStart()`, while explicit `--agent`/`--model` arguments take precedence and omitting `slotId` never guesses across same-harness slots.
- **Create Mode, Dev Mode, and handoff-boundary hot modification ([`personal-mode-state.ts`](../src/shared/personal/personal-mode-state.ts), [`personal-orchestration-service.ts`](../src/main/personal/personal-orchestration-service.ts), [`local-worker-start.ts`](../src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts)):** Saving `.orca/orchestration.json` while Layer 2 workers are in flight sets `pendingHotReload = true` without killing running workers. `notifyWorkerBatonReturned()` removes each completed dispatch from `inFlightWorkerDispatchIds`, and `completeWorkerBatonReturn()` activates the new revision once all in-flight workers in the wave finish.

## Related Documentation

- Standing orders and the `agy` + `Codex` audit loop: [`AGENTS.md`](../AGENTS.md)
- Fork identity, CLI launcher contract, packaging, and upstream sync: [`docs/packaging-and-sync.md`](./packaging-and-sync.md)
- Architectural rationale and rejected alternatives: [`.agents/notes/README.md`](../.agents/notes/README.md)
