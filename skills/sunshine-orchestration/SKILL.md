---
name: sunshine-orchestration
description: >-
  Run work in separate Sunshine Layer 2 Frontline Worker agents and get their
  results back under a strict two-layer topology (Layer 1 Leader -> Layer 2
  Frontline Workers). Use when the user invokes /sunshine-orchestration, asks for
  Sunshine workers or supervision (monitor, task DAGs, ask/reply, decision
  gates), or asks to split, parallelize, or fan out code changes across agents,
  Agent Slots, worktrees, or branches. Also use when the work needs a specific
  supported agent (`antigravity`/`agy`, `claude`, `codex`) or its own local
  Sunshine workspace, or when you are a dispatched Layer 2 Frontline Worker (a
  prompt with Task and Dispatch IDs: ask, worker_done). Harness-native internal
  subagents remain allowed for Layer 1 in-workspace research and inside a single
  Layer 2 worker task. Use `sunshine-cli` for one-way handoffs with nothing
  expected back, terminal control, shell commands, and worktree management.
---

# Sunshine Orchestration

This discovery stub loads the version-matched guide from the Sunshine executable used
for this session.

Sunshine orchestration is for Layer 1 Leader -> Layer 2 Frontline Worker delegation across Sunshine
workspaces and Agent Slots. Never substitute a non-Sunshine subagent tool when the user asked
for Sunshine orchestration. Harness-native internal subagents remain allowed for Layer 1
in-workspace research and as black-box internals inside a single Layer 2 worker task.

## Resolve the CLI for this session

Choose the executable once and reuse it for every later command:

- If the `SUNSHINE_CLI_COMMAND` environment variable is set, use its value. Sunshine
  exports it in sessions it starts when it knows their executable, such as managed
  terminals and agent chats. Ignore `ORCA_CLI_COMMAND`, which may belong to a
  side-by-side upstream Orca session.
- Otherwise, in a dev checkout whose session exposes `ORCA_DEV_REPO_ROOT`, use
  `sunshine-dev`.
- Otherwise, use `sunshine` (`sunshine.exe` on Windows).

Below, `SUNSHINE` is a placeholder for the executable you resolved. Substitute it before
running anything; do not create a shell variable or run `SUNSHINE` literally. This works the
same way in POSIX shells, PowerShell, and cmd.exe.

If the selected executable cannot run, report its exact error and stop. Do not fall through
to another executable, which could silently target a different Sunshine build. Exception: on
Windows, when `SUNSHINE_CLI_COMMAND` or `ORCA_TERMINAL_HANDLE` is set (Sunshine supplied the
executable), a sandboxed shell that reports it as not recognized or access denied before
Sunshine itself runs cannot read Sunshine's install. Re-run that command, and later Sunshine commands,
with escalated permissions before giving up.

## Load the version-matched guide before running Sunshine commands

```text
SUNSHINE skills get sunshine-orchestration
```

That prints the compact, version-matched guide for the exact binary that will handle your
next commands. It covers Sunshine's strict two-layer topology, local workspace
placement, Agent Slots, `.orca/orchestration.json` Create/Dev Mode hot-modify, the
Layer 1 Leader loop, and dispatched-worker obligations. For a conditional action gate
such as local workspace placement, uncertain release recovery, or expanded DAG work, load
only the reference that gate names with
`SUNSHINE skills get sunshine-orchestration --reference references/<file>.md`
(`--references` lists the names). If that binary rejects `--reference`, run
`SUNSHINE skills get sunshine-orchestration --full` and read the named bundled reference before acting.

Use the selected executable's `--help` for commands or flags the guide does not cover. A
`runtime_unavailable` error is usually transient while Sunshine is busy or restarting: wait a
few seconds and retry the command. Before retrying a command that changes something, check whether
it already took effect, and reuse any request ID the error names. `SUNSHINE open` can bring Sunshine's
window to the front over the user's work, so never run it to retry a failed command. Run it only
when the user asks, or when Sunshine is really not running: `SUNSHINE status --json` reports
`result.app.running: false` and no `result.app.restarting`, or every command, `SUNSHINE status` included, still cannot connect
after about 30 seconds of retries. If a command fails with `runtime_access_denied`, your
sandbox blocked the connection: re-run it with escalated permissions, and do not run `SUNSHINE open` or restart Sunshine. If `skills get` is unknown,
explain that updating Sunshine restores the guide; use `--help` for read-only discovery and do not
guess unsupported commands.
