# Sunshine Orchestration

This discovery stub loads the version-matched guide from the Sunshine executable used
for this session.

Sunshine orchestration is for Layer 1 Leader -> Layer 2 Frontline Worker delegation across Sunshine
workspaces and Agent Slots. Never substitute a non-Sunshine subagent tool when the user asked
for Sunshine orchestration. Harness-native internal subagents remain allowed for Layer 1
in-workspace research and as black-box internals inside a single Layer 2 worker task.

<!-- shared: resolver -->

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

<!-- shared-omit: no-guessing -->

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
