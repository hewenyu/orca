# Agent Note: Rewrite Sunshine Client and Daemon Core in Unified POSIX C++20

Status: implemented

## Problem

After rewriting the outer desktop and mobile UI in NSH v0.6.1 (`v2/desktop`, `v2/mobile`), Sunshine still shipped a bundled Node.js runtime (`out/runtimes`), `out/orcad`, Electron build configs, and Rust launchers. That kept package size large, required multiple toolchains (Node 24, Bun, Rust, Swift), and slowed daemon startup and PTY multiplexing.

## Decision

Rewrite the entire underlying client, daemon, PTY host, CLI, and sleep-inhibitor stack in unified **POSIX C++20** (`cpp/`) targeting **macOS `arm64`** (`darwin/arm64`) and **Linux `x86_64` + `arm64`** (`linux/x86_64`, `linux/aarch64`), using vendored C/C++ dependencies under `cpp/third_party/` (`nlohmann/json`, `sqlite3`, `tweetnacl`, `zstd`).

- **Binaries (`cpp/CMakeLists.txt`):** `Sunshine` (native launcher), `sunshined` (headless daemon with `sunshine-headless-daemon` symlink and detached `--pty-host`), `sunshine` (CLI with stripped Phase 1 refusals and strict two-layer guard), and `sunshine-keep-awake` (sleep inhibitor).
- **Unified Sunshine identity:** Default profile `~/.sunshine` (`SUNSHINE_USER_DATA`/`SUNSHINE_USER_DATA_PATH` with `ORCA_USER_DATA*` fallback), runtime files `sunshine-runtime.{json,sock}`, `sunshine-devices.json`, `sunshine-e2ee-keypair.json`, deep-link `sunshine://pair?code=...` (also accepts `orca://pair?code=...`), and E2EE protocol `sunshine-mobile-e2ee` (also accepts `orca-mobile-e2ee`). Project config reads/writes `.sunshine/orchestration.json` (schema v2), `sunshine.yaml`, and `.sunshine/issue-command` with read-only fallback to legacy `.orca/` equivalents.
- **Persistent PTY & layout contracts:** `sunshined --pty-host` runs double-forked with `stdin`/`stdout`/`stderr` redirected to `/dev/null` and inherited fds `>= 3` closed so live shells survive `sunshined` restarts. `RpcTerminal` speaks `pty_host`'s NDJSON/base64 protocol (`dataB64`) and `LayoutStore` publishes `PublishedWorkspaceLayout` frames (`epoch`, `seq`, `workspaces` array, `ptyId` + `terminalHandle`, `groupLayout` and `terminal.root` split trees) with live PTY reconciliation on startup.
- **Agent adapter parity:** `AgyAcpAdapter`, `CodexAppServerAdapter`, `ClaudeStreamAdapter`, and `AgentHookServer` preserve protocol-level invariants verified by `v2/scripts/verify-agent-harnesses.mjs`: `agy` `--app-data-dir` relative path, `fs.readTextFile=false` / `terminal=false`, `interaction_*` manual approval, `PreToolUse`/`Stop` exact stdout and `swarm_wait` latch, `/btw` presence lock; `codex` inline `hooks.state`, `initialized` ordering, ask/full-access policies, `thread/revert`; `claude` entrypoint, `--await-initialize`, `/clear` block, `ExitPlanMode` and held `PermissionRequest` handling.
- **Self-contained `v2/` and legacy demolition:** Copy pure shared TS modules, locale catalogs, brand assets (including `entitlements.mac.plist`), and macOS signing scripts into `v2/`. Physically remove `src/`, `mobile/`, `native/`, `v2/launcher/`, `v2/scripts/sunshine-headless-daemon.mjs`, `electron.vite.config.ts`, `components.json`, `resources/`, `tests/`, `cloud/`, `examples/`, `Casks/`, and `config/`.

## Alternatives considered

- **Keep Node/Bun `orcad` with NSH UI:** Rejected. Keeps the bundled Node runtime (`out/runtimes`) and large distribution footprint, defeating the goal of rewriting the runtime core in native code.
- **Rewrite the core in Rust:** Rejected by user decision in favor of unified C++20 across macOS `arm64` and Linux `x86_64`/`arm64`, avoiding Cargo toolcache overhead and aligning with POSIX PTY/socket/SQLite integration.
- **Support Windows and Intel Mac targets:** Rejected by user decision. Narrowing to POSIX targets (`darwin/arm64`, `linux/x86_64`, `linux/aarch64`) keeps the C++20 core compact without ConPTY, Win32 ACLs, or cross-platform registry shims.
- **Remove legacy `orca://` / `.orca/` read fallbacks immediately:** Rejected to preserve smooth migration for existing user repositories and mobile links while writing exclusively Sunshine-branded paths.

## Consequences

- Packaged desktop archives contain zero `out/runtimes` or `out/orcad` directories and only the four small native C++20 binaries (`Sunshine`, `sunshine`, `sunshined`, `sunshine-keep-awake`) beside the NSH UI bundle.
- Build and CI pipelines (`.kiln/workflows/{ci,nsh,release}.yml`) drop Rust/Cargo, Bun, Electron, and Windows desktop jobs and build via CMake + Ninja + NSH v0.6.1.
- Live vendor `agy`, `codex`, and `claude` binaries are absent in headless CI/devbox VMs, so protocol-faithful mock CLI harnesses (`v2/tests/harnesses/{agy,codex,claude}`) validate adapter launch arguments, hooks, and two-layer guard refusals; final live-vendor smoke runs remain recommended on developer machines with authenticated CLIs.
- Standing docs (`README.md`, `AGENTS.md`, `docs/architecture.md`, `docs/packaging-and-sync.md`, `docs/development.md`, `docs/reference/nsh-distribution.md`) and governance manifests (`verify-personal-brand-isolation.mjs`, `docs-ownership.manifest.json`) now point to `cpp/` and `v2/`.
