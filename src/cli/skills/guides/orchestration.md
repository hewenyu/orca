---
name: orchestration
description: >-
  Run work in separate Sunshine Layer 2 Frontline Worker agents and get their
  results back under a strict two-layer topology (Layer 1 Leader -> Layer 2
  Frontline Workers). Use when the user invokes /orchestration, asks for
  Sunshine workers or supervision (monitor, task DAGs, ask/reply, decision
  gates), or asks to split, parallelize, or fan out code changes across agents,
  Agent Slots, worktrees, or branches. Also use when the work needs a specific
  supported agent (`antigravity`/`agy`, `claude`, `codex`) or its own local
  Sunshine workspace, or when you are a dispatched Layer 2 Frontline Worker (a
  prompt with Task and Dispatch IDs: ask, worker_done). Harness-native internal
  subagents remain allowed for Layer 1 in-workspace research and inside a single
  Layer 2 worker task. Use `orca-cli` for one-way handoffs with nothing expected
  back, terminal control, shell commands, and worktree management.
---

# Sunshine Orchestration

If your prompt has a preamble with Task and Dispatch IDs, you are a **Layer 2
Frontline Worker**: follow the preamble. To ask the Layer 1 Leader, run `ask`,
then end your turn; Sunshine wakes you with the answer. Report completion with
`worker_done`. Layer 2 Frontline Workers cannot call Sunshine orchestration to
launch other workers or message sibling workers. To hand work off with nothing
expected back (Layer 1 / operator only), use `orca-cli`. If asked, quote the
settings line or report unknown. Never infer effort from numeric
`reasoning_effort`.

## Sunshine Architecture

1. **Strict Two-Layer Sunshine Topology**: Every orchestration run has exactly two
   Sunshine layers — strictly one **Layer 1 Leader** and multiple **Layer 2
   Frontline Workers**.
   - Only Layer 1 may call Sunshine orchestration (`worker-start`, `run-create`,
     `run-use`, `task-create`, `dispatch`, `agent launch`).
   - Layer 2 Frontline Workers cannot spawn Layer 3 Sunshine workers or message
     sibling workers.
   - Mail from Layer 2 is **star-only** back to the Layer 1 Leader. `agent send`
     is refused for Layer 2 workers.
   - A worker's Layer 2 identity persists even after `worker_done`, so completed
     workers still cannot cross the Layer 1 boundary.
2. **Harness-Native Internal Subagents Allowed**: Each supported harness
   (`antigravity`/`agy`, `claude`, `codex`) may use its own native internal
   subagents for Layer 1 in-workspace research or inside a single Layer 2 task.
   Those subagents stay an internal detail; the Layer 2 Frontline Worker remains
   solely responsible for reporting its deliverable back to the Layer 1 Leader.
3. **3 Supported Agents & Same-Harness Multi-Instance Decoupling**: Only three
   agent harnesses are supported in Sunshine:
   - `antigravity` (`agy`)
   - `claude` (Claude Code)
   - `codex` (Codex)

   Roles are decoupled from harnesses and models via **Agent Slots** (1 Leader +
   N Frontline Workers). A Layer 1 Leader running `antigravity` (`agy`) can
   launch a Layer 2 Aesthetic `antigravity` (`agy`), or multiple concurrent
   instances of the same harness. Each instance keeps an isolated session, role
   context, and runtime state.

4. **Global Default + Per-Project `.orca/orchestration.json` Override & Hot-Modify**:
   Repo-local `.orca/orchestration.json` (`schemaVersion: 2`, `slots[]`, optional
   `workflow[]`) overrides the global default team (`personalAgentSlots`) when
   present; when absent, Sunshine falls back seamlessly to global defaults.
   Structured Layer 1 Leader sessions automatically receive the effective
   Frontline Workers roster, duties, and dispatch hints. Each role may define an
   optional real `model` (leave empty/omitted to use the harness default). Saving
   a new `.orca/orchestration.json` revision mid-run in Create Mode never kills
   in-flight Layer 2 workers; the updated revision activates automatically once
   the current wave returns.

## Recipe (Layer 1 Leader)

`ORCA` stands for the executable you used to run `skills get`; type it in its
place and use it for every command.

Single-quote `--body`, `--subject`, `--question` and `--note` to keep backticks
and `$()` literal. In fish, double literal backslashes first. Write an apostrophe
as `'\''` in Bash, zsh or fish. In PowerShell double each apostrophe, including
curly ones (`'I''m ready'` or `'I’’m ready'`). In cmd.exe use double quotes for
simple values, as in `--subject "Blocked" --body "Need access"`,
`--question "Which file?"` or `--note "In progress"`. For embedded quotes or
trailing backslashes in Windows PowerShell 5.1 or cmd.exe, or `%` or `!` in
cmd.exe, put the text in a file and pass `--body-file <path>` or
`--note-file <path>`. Keep subjects and questions simple.
Write multiline text to a file with your file tool, then pass that file:
`--body-file`, `--spec-file`, `git commit -F`, `gh ... --body-file`.
Never use heredocs (`<<`) or here-strings (`<<<`); they can hang the shell.
If `send`, `reply`, or `worker-start` fails, do only what the CLI prints and keep
that file unchanged. Never retry on your own or with a new ID.

```text
ORCA orchestration worker-start --spec "<task>" --worktree current --agent <agent>
```

`<agent>` must be one of the 3 supported Sunshine agent ids:
`antigravity` (`agy`), `claude`, or `codex` — whichever the user or effective
project/global Agent Slot specifies (otherwise the agent you are running as).
`worker-start` does not check that the CLI is installed; a missing one fails as
an `agent_readiness` timeout.

- Start independent Layer 2 Frontline Workers at the same time, up to about 4 at
  once, and start the rest as those return. Separate tool calls often run one
  after another, so start each group from one shell command: load
  `references/parallel-start.md` for the POSIX and PowerShell forms. Then **end
  your turn**. "Report back" and "tell me when it's done" still mean end your
  turn; Sunshine wakes you and you report then.
- If a receipt has `next`, follow it. When Sunshine has nothing for you, end your
  turn.
- `--worktree current` uses your local workspace (folder projects stay in
  `current` or an existing workspace selector; `new-child` and `new-top-level`
  create Git worktrees only). For another existing local workspace — when the
  user names or passes one, when work is expected to continue on an existing
  workspace already in progress (such as a branch, PR, or lane from
  `ORCA worktree ps` with no worker of yours to continue), or when `SOUL.md`
  says to — pass `--worktree <selector>` and omit `--repo`; continue a worker
  you started on that work (live, finished, or closed) with `send` rather than
  starting a second one, and never touch unrelated active workspaces. Use a new
  Git worktree only when the user asks or sharing would conflict (or by default
  for fresh, unrelated Git code work from a bot):
  `--worktree new-child --name <short-name>` nests it under yours (bots and
  multi-repo folder workspaces add `--repo <git-repo>`). For one with no parent,
  use `--worktree new-top-level --repo id:<repoId> --name <short-name>`
  (`ORCA repo list --json` gives the id). Load `references/placement-and-remote.md`
  for local workspace placement details. If nothing needs to come back to you
  (the user will work in those chats), don't start workers; per workspace run
  `ORCA worktree create --name <name> --no-parent --agent <agent> --prompt "<brief>" --json`
  and end your turn.
- Pass `--model <id>` only when the user or effective Agent Slot sets an explicit
  model; omit `--model` when the slot leaves its model blank so the harness uses
  its default. If the named model is not one of your agent's models, run
  `ORCA agent models` to find which installed supported agent (`antigravity`,
  `claude`, or `codex`) has it, and use that agent.
- If `worker-start` fails with a `failedStage`, do not rerun it; load
  `references/recovery-and-cleanup.md`. Without a `failedStage` (such as
  `runtime_unavailable`), do only what the CLI prints, including a rerun it asks
  for.
- To talk to a Layer 2 Frontline Worker, use
  `ORCA orchestration send --to dispatch:<dispatch_id> --subject '<clear task title>' --body '<message>'`
  in any state. If the provider accepts input mid-turn, mail can steer a busy
  chat without stopping it. Otherwise mail waits for the turn to end.
  A finished or closed worker you started in this Run can take direct follow-up
  work too instead of starting a second worker with `worker-start`: Sunshine
  continues it in place or reopens its saved conversation/thread as a follow-up
  Task that reports with `worker_done`. Use the default `--type status` (or
  `dispatch`/`handoff`), not `--type question` (which refuses finished workers);
  the `--subject` becomes the follow-up task title, and the receipt reports
  `follow_up`, `reopened`, or `started_fresh`. Find a finished worker's
  `dispatch:<dispatch_id>` from `ORCA orchestration worker-list`, its Item link,
  or a bot's `ORCA bot work list`; if its Item is closed or no longer listed,
  check `ORCA bot item list --all` then `ORCA bot item show <n>` (do not scan
  unrelated Items). Only the Layer 1 Leader chat coordinating that Run can send
  follow-ups to its finished worker; if `send` refuses with `consumer_fenced`
  (started from another chat) or `dispatch_inactive`, start a new worker in its
  workspace with `worker-start --worktree <selector>`. In the same chat, `send`
  without `--item` continues a finished worker even when it belonged to an
  earlier Item; pass `--item <n>` only for a finished worker that has no Item or
  already belongs to open Item `<n>` (do not rebind a worker to a different Item
  — omit `--item`, or reopen its completed Item with
  `ORCA bot item set <n> --status in-progress`, asking first if your owner
  canceled it). Only a worker you started counts; unrelated work, an
  independent/blind review, an explicit fresh start, and parallel work each get
  a new worker (the same folder alone is not a continuation).
  Add `--interrupt` to stop a running worker's current turn and make the message
  the next input. Check the receipt; if the worker couldn't be interrupted, it
  gets normal mail.
- Bots: status never wakes. A bot's `--type status` to another bot or to its own
  other chat goes on an item, and the other bot reads it there. To answer a bot
  waiting on you, use `ORCA orchestration reply --id <message_id>`; to make one
  act, send `--type question` or `--type handoff`. While that bot waits on your
  answer to its question or handoff (24 hours, or until its item closes), a
  status to it is refused: reply to it instead. A reply can follow an earlier
  acceptance, and each reply wakes the asker.

Never:

- Poll or run watch scripts: a script's plain `check` takes your mail, so it is
  hidden from you and Sunshine has nothing to wake you with. Sunshine wakes you.
- Steer or read through a worker's terminal: a worker may be a chat with none.
  Use `send` to steer and
  `ORCA orchestration worker-read --dispatch <dispatch_id>` to read its recent
  output; both work for every worker.
- Make checkouts yourself; let `worker-start` create a worker's workspace.
- Attempt to launch Layer 3 Sunshine workers or message sibling workers from inside a
  Layer 2 worker session.

## When Sunshine Wakes You

- In a chat, each message arrives whole as its own message: act on it. A wake
  that names a `check` command (a terminal, or one message too large for a chat
  message) means run that command. Answer a `question` with
  `ORCA orchestration reply --id <message_id> --body '<answer>'` when the answer
  follows from the task or the user's instructions; otherwise ask the user first.
  While you ask the user, keep the worker (the question's `from`) waiting with
  `ORCA orchestration send --to dispatch:<dispatch_id> --thread-id <message_id> --subject 'Asking the user' --body '<what you asked>'`.
- An `escalation` with `stopReason` means the worker stopped without
  `worker_done`: for `lost`, inspect `worker-show` first — the original agent
  may still be running, and `unverifiable` liveness does not authorize sending
  mail or retrying (report the uncertainty instead); for `exited`, process exit
  is confirmed — stop if needed, then retry it or tell the user; for other stop
  reasons, steer it with `send`, stop and retry it, or tell the user.
- A `worker_done` settles its Task; never mark a reported failure completed.
- When every worker in the wave has settled, evaluate deliverables against the
  task acceptance criteria (and optional `.orca/orchestration.json` workflow
  criteria, when configured) and report to the user per Task: outcome, evidence,
  open blockers.
- Lost track? `ORCA orchestration inbox --terminal run:<run_id> --limit 50`
  shows mail `check` already handled.

Finished workers close on their own unless `worker-list` gives one a `next`;
follow it. Kept-open workers, including new-workspace ones, stay open for the
user. A closing worker also closes the setup terminal and startup tabs its start
opened, and terminals it created without `--keep-open`; a failed setup stays
open. `send` reopens a closed worker when you need it again. Start a worker in
your workspace with `--keep-open` when the user will keep using its chat after
it reports: they want to watch it or talk to it. To keep one already started,
run `ORCA orchestration worker-keep-open --dispatch <dispatch_id>`.

## Task Spec

Make each spec self-contained: the target, the change, constraints, what the
worker may edit, and the evidence that proves it is done. Say what the
deliverable is. A failing command or check the worker runs is a result to report
(succeeded), not a failed Task, unless it keeps the worker from finishing. A Task
that succeeds unblocks its dependents even when its report lists problems; if a
later Task should start only on good results, start it yourself after reading
the report instead of making it depend on this one. Send fixes to a worker unless
the user gave them to you.

Fetch this guide once. Summarize the worker's evidence; rerun checks only for a
gap or contradiction.

## Safety

Silence, a timeout, or `unverifiable` liveness alone never proves exit or
authorizes autonomous recovery. For explicit user cancellation or assignment
abandonment, load `references/recovery-and-cleanup.md`: requesting a guarded stop
or fencing an assignment does not prove its agent stopped.

## References

`ORCA skills get orchestration --reference references/<file>.md`

| Situation                                                          | Reference                            |
| ------------------------------------------------------------------ | ------------------------------------ |
| Task DAGs, several Runs (Layer 1 Leader only)                      | `references/coordinator-loop.md`     |
| Local workspace placement: child/top-level Git worktrees & folders | `references/placement-and-remote.md` |
| Group messages & star-only Layer 2 mail rules                      | `references/messaging-and-gates.md`  |
| A failed or unknown worker; retry, stop, reset                     | `references/recovery-and-cleanup.md` |
| How a worker ends: settled, ended, destroyed                       | `references/worker-teardown.md`      |
| Several independent workers at once (Layer 1 Leader only)          | `references/parallel-start.md`       |
| Custom argv or terminal layout (Layer 1 Leader only)               | `references/low-level-topology.md`   |
