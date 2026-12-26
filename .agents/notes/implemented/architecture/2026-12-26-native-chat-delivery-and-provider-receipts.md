# Agent Note: Correlate provider replies and persist chat receipts instead of inferring success from writes

Status: implemented

## Problem

Successful writes can precede failures. Test doubles accepting empty thread IDs hid startup races. RPC success concealed incompatible envelopes, unanswered prompts, lost queue entries and empty attachments.

## Decision

Use one reader per provider process. Correlate replies by request ID. Resolve grouped inputs after validating and writing every answer. Serialize mutations separately from replays. Allow cancellation during waits.

Persist outcomes, queue order and conversation boundaries. Rewind and clear start a new epoch to invalidate previous operations. Clear keeps messages behind a divider and resets the cursor. Restart pauses the queue and expires orphan prompts.

All accepted inputs to one turn share the answer. Exclude refusals. Deleting a card proves no rejection. Stopping a turn cannot prove a follow-up was read.

Claude Code 2.1.358 interrupts a step before echoing a steer. Match replay UUIDs to stable prompt IDs. End the stream, then wait for a root result or idle. Child results cannot settle the parent.

Only assistant message UUIDs identify Claude checkpoints. Keep an ACP copy’s final sequence until delivery succeeds. After restart restore history since the latest clear.

A separate handoff receipt binds the PTY to the requested pane and records its group. Pass prompts as single arguments. Resize both grids because a viewport change can precede the first alternate-screen frame.

Claim a worker task and register dispatch atomically before launch. Separate identifiers track launch replays, first-turn waits and worker results. A terminal journal state settles dispatch. Recheck settlement before clearing a failed result.

Let the PTY host own input receipts across daemon restarts. Replays carry a request ID and input digest, never send input and cannot target a replacement PTY. New input ends unconfirmed observation.

Keep one PTY socket reader across simultaneous cold launches. Route activity even when a pane is hidden so another tab can report questions without forwarding its terminal output. Retain the last status per live process incarnation for daemon reconnects.

An OSC report carries no provider session ID. For opt-in idle hibernation, verify the local Codex executable in the PTY foreground group and match its single open rollout to the workspace and completed turn. Recheck that evidence at stop time. Keep the resume ID outside the client-supplied layout and record it before stopping. Other platforms and ambiguous process groups keep running.

A settings confirmation can outlive its PTY. Recheck the ownership and incarnation at the PTY host and serialize the inventory check against terminal creation for a single-session workspace stop. Use a distinct scoped command so older hosts reject it without attempting an unscoped kill. Only explicitly selected targets may be stopped while siblings remain live.

Probe installed CLIs before chat creation and for the team picker. Cache by agent and directory in memory. Support refresh and retain valid results on transient errors. Keep waits off the WebSocket reader and stop probes at shutdown.

Read v4 turns without IDs using local row identity. Treat incomplete prompts as inactive and preserve disk records. Row IDs cannot authorize answers or prove provider checkpoints.

Exercise the daemon with desktop request builders, reducer and CLI. In isolated homes, use loopback replies for timing and local inference for model-driven calls.

Identify tool calls within a turn because providers reuse IDs. Prefer final command output to streamed text and retain agy output across status-only updates. Declined and nonzero Codex commands fail. Close outstanding calls with the turn, distinguishing cancellation and interruption from missing results.

Store tool output and patches with their byte count and digest. Publish a UTF-8 preview of up to 16 KiB and mark the item as shortened so the desktop can request the original by ID. Bound very large detail replies below the WebSocket frame budget and report truncation. Keep tool text out of conversation search and handoff.

agy 1.6.4 emits identical ACP warnings and `end_turn` for some HTTP failures and quoted model replies. Hold complete warnings until further output or completion. For a final warning with a `step-N` ID, match the completed step and cascade ID in the active slot. Read only step metadata and identity without creating a database or waiting for locks. Otherwise use the original text rules.

A denied agy command can be the last event before `end_turn`. Keep the failed tool and resolved permission visible. An explicit `end_turn` completes the conversation turn even when no assistant text follows, unless a cancellation or provider error takes precedence.

Show provider retries in live snapshots. Recording each attempt would advance the journal and leave expired countdowns in history.

## Alternatives considered

- Derive success from process liveness or a successful write. Neither proves the provider accepted the request or produced an answer.
- Convert a provider failure into an automatic retry. Once a message has left the host, retrying can repeat an action. Only a proven pre-send Claude sign-in refusal gets a single fresh startup check.
- Run model inference in every pull request. Local hardware and model availability vary, and deterministic prompts cannot reliably trigger every error, approval or cancellation race.
- Ignore interruptions indefinitely. A Stop can end with only an idle frame.
- Resume the most recent transcript in a directory. Two live terminals can share that directory, so its modification time cannot identify the requested turn.

## Consequences

Protocol tests cover ordering, refusal and restart without accounts. Local inference verifies CLI launch flags and response shapes for specific versions and endpoints. It cannot verify vendor login, model quality or every tool.
