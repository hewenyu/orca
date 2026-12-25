# Agent Note: NSH desktop access to the headless runtime

Status: proposed

## Problem

A native desktop needs the same runtime methods, subscriptions and terminal frames as the existing desktop. A paired phone has different permissions.

## Proposal

Use the packaged Node host in an isolated profile. Enable a dedicated WebSocket upgrade only for the v2 launcher. Authenticate the connection from the local runtime metadata and stamp desktop identity in the server. Keep per-request cancellation separate from connection lifetime. Reuse the current method registry, shared schemas and terminal codec.

Keep one session writer and hydration baseline per local connection. Reject writes when another window has published a newer session. Allocate an independent wire ID for each terminal attachment so a late event from a cancelled subscription cannot reach a replacement pane.

The workbench reads the same layout snapshot and incremental records as the existing clients. It sends durable changes through the layout service. NSH Storage holds local preferences and the last focused group, tab and terminal pane per workspace. Validate these IDs against the next layout before reporting the view. Files belong to the selected catalog workspace even while a floating terminal has focus. A lost layout sequence requires a fresh snapshot. If the desktop cannot deliver a cancellation, reconnect to release the old subscriptions.

Keep unsaved text in the native window above its reconnecting runtime session. Report the dirty state to the layout owner. Check the original disk signature and the expected execution host on each save. Use file watch events to refresh clean views and surface conflicts in dirty ones. Ask before dropping edits or discarding tracked changes.

On Linux, move deleted items to the user's FreeDesktop trash. Only the local desktop owner can request a move. Validate both the selected workspace and the canonical parent. Keep restoration IDs tied to the original path and inode in memory. Restore through the shared no-clobber path. Refuse a redo after the item changes. A full disk, another volume or an unavailable trash leaves the original item in place.

Use the existing Git service for repository operations. Review the current index and worktree before destructive actions. Compare file revisions when a user confirms a discard. Check the operation identity on conflict actions and use the editor's lossless conditional write when applying conflict choices. Obtain graph pages with the history token and derive lane positions from the shared view models. Address a commit comparison by full object ID.

Diff comments and chat drafts live above the reconnecting connection. Keep a comment with its original line text if the file changes. Hand the chosen comments to a chat draft for review before the user sends them.

Use the shared live reader to join the journal, current requests and incremental output. Preserve the operation ID and payload fingerprint if a send loses its reply. Let the journal decide when a rejected message belongs back in the queue. A queued edit acquires a host lease and rechecks the body fingerprint when the tab returns. Require confirmation before relaxing a permission policy. Keep signing in inside the local CLI.

Keep host preferences in the existing settings stream. Apply only the changed keys through the appropriate RPC. Store device choices such as language with the native window preferences. Stage the renderer catalogs as local NSH assets and load one language on demand. Use the existing mobile plural rules with lookup matching because the NSH engine lacks Intl.Locale. Translate only UI copy. Preserve project names, terminal output, chat content and percent signs before placeholders.

Publish the active terminal palette to the host for color queries. Translate SGR only on the NSH display stream so scrollback, other clients and raw PTY traffic stay intact. Launch CLI forks with a separate working directory and environment so the host can detect the executable and apply version-specific isolation.

Reserve machine settings, helper installs and manual cleanup for authenticated local desktop connections. A reviewed cleanup must still match the selected worktree inside the lifecycle queue. Check for new work and protected state before stopping terminals and removing the checkout. Keep the branch. Persist unsaved editor, chat and review state indicators until the client reports a clean view.

Scope project edits to the expected project revision and repository identity. Show the host's protection level before binding a secret. Disable vault writes without encrypted storage. Deliver resolved values only to the target process. A project page can inspect the binding and its availability without reading the value.

## Alternatives considered

Inlining all languages as JS adds about 50 MB of bytecode. Bundling catalogs as data keeps the startup program small and works offline. The mobile web catalog covers only part of the desktop.

A second daemon would duplicate the runtime, worktree and PTY ownership rules. Using the mobile pairing protocol for the desktop would require exposing desktop operations to a different caller class. Closing the multiplex on every cancellation would interrupt unrelated terminals. A second layout store in NSH would require bidirectional synchronization for every pane change and introduce a second writer. Saving on every keystroke would change project files without an explicit save and could overwrite a concurrent edit.

## Acceptance criteria

Validate authenticated cold startup, refusal of unauthenticated and browser-origin requests, workspace isolation, subscriptions, terminal input, resize and reattachment. Compare isolated Linux GTK and Electron sessions with the same project, settings and viewport. Check sidebar resizing, splits, folder workspaces, metadata, navigation, file search and reconnection using real host processes. Restart the daemon with two groups and a non-final tab selected in the second group.

## Risks

The bearer grants owner access. Keep it in private metadata and out of URLs, logs and arguments. A lost connection must release subscriptions and terminal drivers. Test LAN pairing independently from the local desktop. Host-key encryption protects a copied bindings file but cannot protect against an attacker who can also read the host key.
