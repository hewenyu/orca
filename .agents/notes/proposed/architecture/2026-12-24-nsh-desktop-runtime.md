# Agent Note: NSH desktop access to the headless runtime

Status: proposed

## Problem

A native desktop needs the same runtime methods, subscriptions and terminal frames as the existing desktop. A paired phone has different permissions.

## Proposal

Use the packaged Node host in an isolated profile. Enable a dedicated WebSocket upgrade only for the v2 launcher. Authenticate the connection from the local runtime metadata and stamp desktop identity in the server. Keep per-request cancellation separate from connection lifetime. Reuse the current method registry, shared schemas and terminal codec.

Keep one session writer and hydration baseline per local connection. Reject writes when another window has published a newer session. Allocate an independent wire ID for each terminal attachment so a late event from a cancelled subscription cannot reach a replacement pane.

## Alternatives considered

A second daemon would duplicate the runtime, worktree and PTY ownership rules. Using the mobile pairing protocol for the desktop would require exposing desktop operations to a different caller class. Closing the multiplex on every cancellation would interrupt unrelated terminals.

## Acceptance criteria

Validate authenticated cold startup, refusal of unauthenticated and browser-origin requests, workspace isolation, subscriptions, terminal input, resize and reattachment. Review the complete M1 protocol and native UI before advancing to the workbench.

## Risks

The bearer grants owner access. Keep it in private metadata and out of URLs, logs and arguments. A lost connection must release subscriptions and terminal drivers. Test LAN pairing independently from the local desktop.
