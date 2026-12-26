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

## Structured Agent Adapters & Hooks (`cpp/src/agents/`)

- **`AgyAcpAdapter` (`agy_acp_adapter.cpp`):** Relative `--app-data-dir`, `fs.readTextFile=false` / `terminal=false`, `session/new` vs `session/resume`, manual approval on `interaction_*`, slash-command escaping (`/\u200Bclear`).
- **`CodexAppServerAdapter` (`codex_appserver_adapter.cpp`):** Inline `-c hooks.state={...}`, `initialized` ordering, ask/full-access policy mapping, `thread/revert`, MDM-locked MCP guard, trusted TOML hash patching.
- **`ClaudeStreamAdapter` (`claude_stream_adapter.cpp`):** `--await-initialize` gating, `--session-id` / `--resume`, blocked `/clear`, manual approval on `AskUserQuestion` / `ExitPlanMode` / held `PermissionRequest`, `logicalParentUuid` tracking.
- **`AgentHookServer` (`agent_hook_server.cpp`):** `agy` `PreToolUse` (0-byte stdout) / `Stop` (`{"decision":""}`), `swarm_wait` working latch, `/btw` presence-lock filtering, and hybrid `OSC 7501` activity consumption. `agentStatus.getSnapshot` returns an array; `agentStatus.subscribe` pushes `{"rows": [...], "statuses": [...]}`.

## Workspace Layout & Terminal Contracts

- **`LayoutStore` (`cpp/src/storage/layout_store.cpp`):** Persists `PublishedWorkspaceLayout` (`worktreeId`, `groups: [{ id, tabIds }]`, `groupLayout`, `tabs`, `editorFiles`, `browserTabs`). Emits `{ type: "snapshot", epoch, seq, workspaces: [{ key, layout }] }` and `{ type: "workspace", key, seq, layout }`.
- **Pane lifecycle:** `startPane` / `restartPane` spawns PTYs outside `mu_` and sets both `ptyId` and `terminalHandle`. Startup `reconcile_live_ptys()` keeps surviving PTYs attached and marks ended panes `sleeping`.
- **`RpcTerminal` (`cpp/src/daemon/rpc_terminal.cpp`):** Translates binary `terminal.multiplex` frames (`Subscribe`, `Input`, `Resize`, `Unsubscribe`) into `pty_host` NDJSON/base64 commands, resizing before taking snapshots.

## Disabled Upstream Features

Defined in `v2/shared/personal/phase1-surface-policy.ts` and enforced in `cpp/src/orchestration/two_layer_guard.cpp` and `cpp/src/cli_main.cpp`:

- **Enabled:** `antigravity` (`agy`), `claude`, `codex`, local workspaces/Git/files/AI Vault, persistent terminals, two-layer orchestration, and local LAN **Mobile E2EE v2** pairing & control.
- **Disabled (`phase1_surface_disabled`):** Remote hosts (`ssh.*`, cross-machine dispatch, `pairing.pairedDesktop.*`), Embedded Browser, Mobile Emulator, AI provider account management, MCP server management, cloud sign-in/sharing, OS Keychain prompts, Computer Use, Automations, Bots/external connectors, Claude Agent Teams, plugins, voice dictation, and stats/cloud diagnostics.

## Related Documentation

- Standing orders: [`AGENTS.md`](../AGENTS.md)
- Brand identity, packaging, and upstream sync: [`docs/packaging-and-sync.md`](./packaging-and-sync.md)
- Development and verification workflows: [`docs/development.md`](./development.md)
- C++20 rewrite rationale: [`.agents/notes/implemented/architecture/2026-12-26-cpp20-sunshine-client-and-daemon-rewrite.md`](../.agents/notes/implemented/architecture/2026-12-26-cpp20-sunshine-client-and-daemon-rewrite.md)
