# Agent Note: Preserve existing local commands during CLI registration

Status: implemented

## Problem

A machine may have an existing script or link under the same command name. Checking whether the path is executable gives no proof of ownership. Replacing an unrelated file loses the original entry.

## Decision

Install by creating a symlink in an empty slot. Only a direct link to the CLI beside this daemon counts as installed. Serialize changes within the daemon. For removal, move the candidate into a fresh private directory on the same filesystem. Check its device, inode and link target against the inspected entry before unlinking. If the entry changed, restore it exclusively. If the slot is occupied again, retain the moved item and report its path.

## Alternatives considered

An unconditional unlink discards user data. Checking a link then unlinking its public path still allows a different file to arrive between the two operations. Automatically taking over links to older build paths would require evidence of their origin that this installer does not store.

## Consequences

See [installed command](../../../../docs/packaging-and-sync.md#installed-command) for the user-facing behavior. The isolated host check exercises repeated installation, ordinary removal and collisions with user files and dangling links.
