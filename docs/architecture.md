# Sunshine Architecture

Sunshine (`hewenyu/orca`, branch `personal`) is a local-first **two-layer multi-agent IDE** combining a self-contained **NSH v0.6.1** native UI (`v2/`) with a unified **POSIX C++20** client, daemon, PTY host, and CLI (`cpp/`). Supported desktop targets are **macOS `arm64`** (`darwin/arm64`) and **Linux `x86_64` / `arm64`**.

## Runtime Stack

- **Native launcher (`cpp/src/launcher_main.cpp` → `Sunshine`):** Prepends bundled `v2/bin` to `PATH`, exports `SUNSHINE_DAEMON_PATH`, and execs `sunshine-ui` (or `sunshined`).
- **Headless daemon (`cpp/src/daemon/` → `sunshined`, symlinked as `sunshine-headless-daemon`):** Serves loopback desktop HTTP/WS (`/local-health`, `/local-ws`), local Unix socket RPC (`sunshine-runtime.sock`), optional LAN Mobile E2EE v2 listener (`sunshine-mobile-e2ee`, also accepts `orca-mobile-e2ee`), and the local Agent Hook HTTP server (`127.0.0.1`).
- **Detached persistent PTY host (`sunshined --pty-host`):** Double-forked with `stdin`/`stdout`/`stderr` redirected to `/dev/null` and inherited fds `>= 3` closed so live shells and scrollback survive `sunshined` restarts. Speaks NDJSON + base64 (`dataB64`) over `<profile>/daemon/pty.sock`.
- **CLI (`cpp/src/cli_main.cpp` → `sunshine`):** Enforces Phase 1 stripped command refusals before `--help` and sends authenticated caller metadata to the daemon over `sunshine-runtime.sock`.
- **Sleep inhibitor (`cpp/src/keep_awake_main.cpp` → `sunshine-keep-awake`):** Prevents idle sleep via macOS IOKit assertions or Linux `systemd-inhibit` / `gnome-session-inhibit`.
- **Vendored third-party libraries (`cpp/third_party/`):** `nlohmann/json` (v3.11.3), `sqlite3` (v3.38.2 with FTS5/JSON1), `tweetnacl`, and `zstd` (v1.5.7). Zero bundled Node.js runtime or Electron binary.

## Shell Responsibility Boundary

1. **IDE shell and UI (`v2/desktop`, `v2/mobile`):** Git worktree and folder workspace isolation, terminal multiplexing (`terminal.multiplex`), file explorer/diff review, AI Vault lookup, and LAN mobile pairing.
2. **Two-layer orchestration (`cpp/src/orchestration/`):** One **Layer 1 Leader** delegating to multiple **Layer 2 Frontline Workers**.
3. **Agent Slots and team rosters:** Global default slots and per-project `.sunshine/orchestration.json` (schema v2) overrides across `agy`, `claude`, and `codex` (read-only fallback to `.orca/orchestration.json`, including v1 → v2 upgrade).
4. **Create Mode and Dev Mode:** Repo-local config authoring, Leader-supervised execution, and wave-drain hot modification (`pendingHotReload`).

Out of scope for the shell: built-in engineering gate engines, AI provider account management, model routing/billing, and MCP server management. Credentials and MCP servers stay inside each local harness.

## Two-Layer Topology Threat Model and Guarantees

Sunshine is a single-user local IDE where the profile runtime socket token is the process trust boundary. `TwoLayerGuard` (`cpp/src/orchestration/two_layer_guard.cpp`) enforces coordination invariants across all non-desktop callers:

- **Persistent Layer 2 worker identity (`orchestration_db.cpp`):** Matches delegated workers across active and settled (`completed`, `failed`, `circuit_broken`) dispatch rows by `assignee_orca_session_id`, `assignee_handle`, and `assignee_pane_key`, guarded by `process_incarnation` against recycled panes.
- **Star-only messaging:** Layer 2 workers may message or reply only to their owning Layer 1 Leader (`sunshine_session_id:` / `run:` addresses). Sibling or cross-pane `terminal.send` / `orchestration.send` calls return `two_layer_topology_violation`.
- **No Sunshine-layer Layer 3 spawning:** Active and settled Layer 2 workers are refused `agent.launch`, `orchestration.workerStart`, `runCreate`, `terminal.create`/`split`, and related kickoff calls with `nested_worker_depth_exceeded` or `two_layer_topology_violation`. Harness-native internal subagents remain allowed inside one Layer 2 task.
- **No `agent.send` peer chat:** Refused with `phase1_surface_disabled`.

Use `sunshine orchestration worker-start --worktree current --agent codex --spec "Review the current change"` from a Leader chat or terminal. A local start claims a task, registers the worker and submits the brief to a new chat. It returns the dispatch ID for the Worker Dock, the first request ID for `agent wait` and the orchestration request ID for `--retry-request`. Use an existing workspace and a pending task without dependencies when passing `--task`.

## Structured Agent Adapters & Hooks (`cpp/src/agents/`)

The [session service](../cpp/src/agents/agent_session_service.cpp) checks operation IDs, runtime fences and payload fingerprints. The [journal](../cpp/src/agents/journal_engine.cpp) stores messages, prompts, queues and receipts. `agent wait` reports `shared` for every request answered together and `unproven` for removed or unanswered messages. Confirmed `/clear` retains the chat ID and archive while resetting the provider cursor and journal epoch.

- [Model discovery](../cpp/src/agents/model_catalog.cpp) uses Codex `model/list`, Claude `list_models` and `agy models` before a chat starts. Concurrent reads share a listing per workspace and agent.
- [agy](../cpp/src/agents/agy_acp_adapter.cpp) runs `agy acp`. Immediate instructions use [concurrent prompts](../cpp/src/agents/agy_steering.cpp). Queued instructions wait. Interactive forms always require answers. Fork and rewind start a new session with bounded, role-labelled text through the selected reply. Attachments and tool results are excluded.
- [Codex](../cpp/src/agents/codex_appserver_adapter.cpp) waits for app-server initialization and a thread ID. It uses the current turn ID for steering and interruption. It supports conversation rewind, checkpoint forks and provider compaction.
- [Claude Code](../cpp/src/agents/claude_stream_adapter.cpp) initializes streaming, resumes transcripts and separates planning from permissions. [Immediate messages](../cpp/src/agents/claude_turns.cpp) interrupt steps within a turn. A first-party sign-in block returns unsent input to the queue. Fork and rewind require a saved assistant UUID and leave the chat unchanged if missing.
- [Provider retries](../cpp/src/agents/provider_retry.cpp) appear on the active Claude or Codex turn, including after a desktop reconnect. The CLI owns retries. The daemon keeps this status in memory and clears it when progress resumes or the turn ends.
- [AgentHookServer](../cpp/src/agents/agent_hook_server.cpp) combines hook events, native chat turns and [OSC 7501](../cpp/src/pty/program_status.cpp) reports. `agentStatus.getSnapshot` and `agentStatus.subscribe` identify the pane, workspace, agent and active turn. A question or permission request is `waiting`. A sign-in block is `blocked`. An idle terminal alone carries no success verdict.

## Workspace Layout & Terminal Contracts

- **`LayoutStore` (`cpp/src/storage/layout_store.cpp`):** Persists `PublishedWorkspaceLayout` (`worktreeId`, `groups: [{ id, tabIds }]`, `groupLayout`, `tabs`, `editorFiles`, `browserTabs`). Emits `{ type: "snapshot", epoch, seq, workspaces: [{ key, layout }] }` and `{ type: "workspace", key, seq, layout }`.
- **Pane lifecycle:** `startPane` / `restartPane` spawns PTYs outside `mu_` and sets both `ptyId` and `terminalHandle`. Startup `reconcile_live_ptys()` keeps surviving PTYs attached and marks ended panes `sleeping`.
- **`RpcTerminal` (`cpp/src/daemon/rpc_terminal.cpp`):** Translates binary `terminal.multiplex` frames (`Subscribe`, `Input`, `Resize`, `Unsubscribe`) into `pty_host` NDJSON/base64 commands, resizing before taking snapshots. Terminal launches in existing workspaces pass the submitted prompt as one argument to the selected CLI. A matching operation ID returns the saved pane and delivery receipt.
- [Exact stops](../cpp/src/daemon/terminal_stop.cpp) verify workspace, process incarnation and live inventory. Only `targetOnly` allows siblings. The PTY host retains up to 16 stopped sessions with `keepHistory`.
- The PTY host keeps 256 [prompt receipts](../cpp/src/pty/prompt_receipts.cpp) per incarnation. `sunshine terminal send --terminal <handle> --text <text> --enter` returns a request ID. With matching input, `--retry-request <id>` retrieves the receipt without writing. `--wait-submit <seconds>` waits up to one hour for a recognized agent’s new OSC 7501 working state. Other terminals confirm only input acceptance.
- The PTY host restores background activity on reconnect. [Reads](../cpp/src/daemon/terminal_io.cpp) return the screen or complete lines after a cursor. A send receipt records bytes written. Agent receipts verify completion.
- Linux supports [experimental idle hibernation](../cpp/src/pty/codex_activity.cpp) for a local Codex TUI using its default home. The host requires a completed turn, an inactive pane, no newer input and one matching session file held open by the foreground Codex process. If it cannot verify the binding, the process stays open. Selecting a sleeping pane starts `codex resume` with the saved ID.

## Disabled Upstream Features

Defined in `v2/shared/personal/phase1-surface-policy.ts` and enforced in `cpp/src/orchestration/two_layer_guard.cpp` and `cpp/src/cli_main.cpp`:

- **Enabled:** `antigravity` (`agy`), `claude`, `codex`, local workspaces/Git/files/AI Vault, persistent terminals, two-layer orchestration, and local LAN **Mobile E2EE v2** pairing & control.
- **Disabled (`phase1_surface_disabled`):** Remote hosts (`ssh.*`, cross-machine dispatch, `pairing.pairedDesktop.*`), Embedded Browser, Mobile Emulator, AI provider account management, MCP server management, cloud sign-in/sharing, OS Keychain prompts, Computer Use, Automations, Bots/external connectors, Claude Agent Teams, plugins, voice dictation, and stats/cloud diagnostics.

## Related Documentation

- Standing orders: [`AGENTS.md`](../AGENTS.md)
- Brand identity, packaging, and upstream sync: [`docs/packaging-and-sync.md`](./packaging-and-sync.md)
- Development and verification workflows: [`docs/development.md`](./development.md)
- C++20 rewrite rationale: [`.agents/notes/implemented/architecture/2026-12-26-cpp20-sunshine-client-and-daemon-rewrite.md`](../.agents/notes/implemented/architecture/2026-12-26-cpp20-sunshine-client-and-daemon-rewrite.md)
