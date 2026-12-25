# Agent Note: Package the Sunshine runtime with NSH instead of depending on the checkout

Status: proposed

## Problem

An NSH desktop package contains a view runner and assets. Opening that directory alone does not start the production backend. A phone needs the paired mobile role and must never start or impersonate this backend.

## Proposal

Ship a small native launcher next to the NSH runner. Resolve the bundled pinned Node executable and host relative to the installation. Keep its data and the PTY server outside the installation. Test an extracted release with an empty profile and without the developer tools on PATH. Build the updater manifest over the finished archives, including the host. Only wire in update trust when the release builder supplies the public key.

Use a single Solar Aperture drawing to generate the platform containers and the desktop mark. A fresh drawing replaces the unavailable local master. Switch `v*` tag macOS DMG/ZIP releases on Kiln to the native NSH package ([note](../../implemented/process/2026-12-25-nsh-macos-dmg-release-on-kiln.md)).

Use a separate mobile TSX entry with the shared pairing contract and encrypted session implementation. Require explicit confirmation of the destination before dialing any link. Reuse the RPC client above the encrypted transport, keeping desktop launch and owner credentials out of the phone bundle. Desktop GTK can exercise this entry at phone sizes and test the production wire on Linux. Native mobile builds still require device verification.

Keep review drafts in memory across a temporary disconnect or lock and restore them only for the same paired device. Store published notes on the workspace. A delete carries the reviewed revision and the workspace instance identifier to the store. A second client can edit the same note between confirmation and persistence. Checking only the ID or re-reading before submission would still allow that edit to be lost.

## Alternatives considered

- A command in the user's global PATH would let unrelated installations select the server version. It would also require a developer setup after extraction.
- Installing a TSX-only update cannot replace an incompatible backend or native dependency.
- Reinterpreting a legacy full-list clear as a conditional deletion would change its documented behavior. The new request fields are optional, so an older host leaves the note intact and the client reports the failed removal.
- A WebView wrapping the existing mobile site would keep a second renderer between terminal input and the operating system.

## Acceptance criteria

- An unpacked Linux app opens its own PTY with no system Node or NSH. A separate client can subscribe to the session using its temporary profile.
- A signed release manifest describes the final archive hash, app identity and version. Development builds without a configured trust root offer no automatic install.
- An NSH phone can pair, reconnect, select a workspace and drive an encrypted session. A revoked credential cannot recover access.
- A comment saved on a phone appears on an open desktop diff. A stale deletion preserves the current revision and a recreated workspace rejects the write.
- Record build, runtime and visual results by platform so that desktop evidence cannot substitute for devices.

## Risks

Distribution moves the installed backend while a terminal may still be running. Keep user state out of the replaced directory. A missing signing identity or untested device build must remain visible in release review. The paired phone handles sensitive credentials and can change project files. Keep exported diagnostics free of tokens, source contents and command history.
