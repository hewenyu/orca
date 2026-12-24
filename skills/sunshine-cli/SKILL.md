---
name: sunshine-cli
description: >-
  Operate local Sunshine worktrees, folder contexts, terminals, repos,
  and worktree comments through the `sunshine` CLI. Use when
  the user says "$sunshine-cli", "Sunshine worktree", "child worktree", "spawn
  antigravity/claude/codex in a worktree", "read/wait/send Sunshine terminal",
  "handoff" / "handover" / "give this to another agent", or "ask/tell/message
  another agent". Prefer it over raw git worktree or ad hoc PTYs
  when Sunshine state is involved.
---

# Sunshine CLI

This discovery stub loads the version-matched guide from the Sunshine executable used for this session.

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
SUNSHINE skills get sunshine-cli
```

Run `skills get` as shown, without `--json`: `--json` packs the guide into one escaped line.
If your tool cuts the middle out of the guide, read only the missing line range rather than
loading the whole guide again. Prefer `--json` for other commands. Use the selected
executable's `--help` for commands or flags the guide does not cover. A
`runtime_unavailable` error is usually transient while Sunshine is busy or restarting: wait a
few seconds and retry the command. Before retrying a command that changes something, check
whether it already took effect, and reuse any request ID the error names. `SUNSHINE open` can
bring Sunshine's window to the front over the user's work, so never run it to retry a failed
command. Run it only when the user asks, or when Sunshine is really not running:
`SUNSHINE status --json` reports `result.app.running: false` and no `result.app.restarting`, or every command, `SUNSHINE status`
included, still cannot connect after about 30 seconds of retries. If a command fails with
`runtime_access_denied`, your sandbox blocked the connection: re-run it with escalated
permissions, and do not run `SUNSHINE open` or restart Sunshine. If `skills get` is unknown, explain
that updating Sunshine restores the guide; use `--help` for read-only discovery and do not guess
unsupported commands.
