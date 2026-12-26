# Agent Note: Correlate provider replies and persist chat receipts instead of inferring success from writes

Status: implemented

## Problem

A successful write to a child process says nothing about the next response. A permissive agent double can echo a prompt with an empty thread ID and hide a startup race. Successful RPC replies also hid mismatched desktop envelopes, unanswered prompts, lost queue entries and empty attachment uploads. The desktop, CLI and provider observe different points in the same turn.

## Decision

Keep a single reader for each provider process and correlate replies by protocol request ID. Retain the identifiers assigned by each CLI. Resolve grouped inputs only when every answer is valid and the response has been written. Gate changes to the same chat and protect operation replays independently. A WebSocket can still deliver a cancellation while waiting for a receipt.

Use the journal for per-request outcomes, queue order and conversation boundaries. A provider thread can change while its Sunshine chat stays open. A new journal epoch invalidates old operations after a rewind or clear. Preserve earlier messages behind a clear divider and start the next provider with a fresh cursor. Pause saved work on restart and expire prompts owned by a dead process.

Persist each Claude checkpoint beside the assistant message that produced it. A stream delta ID or a turn ID cannot select a Claude transcript boundary. For portable ACP copies, store the last kept sequence until the first successful write. Rebuild the text from the new history after restart and keep content before the latest clear out of the copy.

The terminal path returns a separate handoff receipt. It binds the PTY to the requested pane, passes prompt text as a single argument and records the actual group. A viewport change can precede the first alternate-screen frame, so resizing must update both grids.

Starting a worker claims its task and registers the dispatch in one transaction before the provider can run. The coordinator gets distinct identifiers for a launch replay, a first-turn wait and the worker result. A terminal state in the journal settles the dispatch. The host checks the settlement again before clearing a failed result.

Keep the prompt receipt with the process that owns the input stream, so it survives a daemon restart but cannot name a replacement terminal. A replay carries only the request identity and an input digest to the PTY host. Only the write path can touch the terminal. Superseding input ends unconfirmed observation.

Keep one PTY socket reader across simultaneous cold launches. Route activity even when a pane is hidden so another tab can report questions without forwarding its terminal output. Retain the last status per live process incarnation for daemon reconnects.

An OSC report carries no provider session ID. For opt-in idle hibernation, verify the local Codex executable in the PTY foreground group and match its single open rollout to the workspace and completed turn. Recheck that evidence at stop time. Keep the resume ID outside the client-supplied layout and record it before stopping. Other platforms and ambiguous process groups keep running.

A settings confirmation can outlive its PTY. Recheck the ownership and incarnation at the PTY host and serialize the inventory check against terminal creation for a single-session workspace stop. Use a distinct scoped command so older hosts reject it without attempting an unscoped kill. Only explicitly selected targets may be stopped while siblings remain live.

A new chat has no provider process and the team picker has no chat. Query the installed CLI without starting a conversation. Keep results scoped to the agent and directory in memory, allow explicit refresh and keep the last valid list on a transient failure. Close pending probes with the daemon and keep waiting off its WebSocket reader.

The v4 C++ adapters wrote completed turns without a turn ID and left some prompt records without the fields required for interaction. Restore the local row identity only on read and show obsolete requests as inactive. Retain the original records on disk. A row identity cannot prove a provider checkpoint or authorize an answer.

Exercise the C++ daemon with the desktop request builders, event reducer and CLI. Keep a separate opt-in check for installed CLIs connected to a local inference server. Both paths use isolated homes.

Give each provider call a local journal item within the turn. The same provider ID can appear in a later turn. Prefer the final command output over streamed text and keep the last agy output when a status update omits it. A declined command or a nonzero Codex exit closes as failed. Closing a turn also ends its remaining calls. Explicit cancellation or interruption is distinguishable from a missing final result.

Store tool output and patches with their byte count and digest. Publish a UTF-8 preview of up to 16 KiB and mark the item as shortened so the desktop can request the original by ID. Bound very large detail replies below the WebSocket frame budget and report truncation. Keep tool text out of conversation search and handoff.

## Alternatives considered

- Derive success from process liveness or a successful write. Neither proves the provider accepted the request or produced an answer.
- Convert a provider failure into an automatic retry. Once a message has left the host, retrying can repeat an action. Only a proven pre-send Claude sign-in refusal gets a single fresh startup check.
- Run model inference in every pull request. Local hardware and model availability vary, and deterministic prompts cannot reliably trigger every error, approval or cancellation race.
- Resume the most recent transcript in a directory. Two live terminals can share that directory, so its modification time cannot identify the requested turn.

## Consequences

Protocol tests can exercise ordering, refusal and restart behavior without accounts. They cannot establish vendor login, model quality or all tool behavior. The separate live check detects incompatible launch flags and response shapes. A recorded local-model pass covers only the tested CLI versions and endpoints.
