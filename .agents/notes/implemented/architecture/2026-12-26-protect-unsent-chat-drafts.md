# Agent Note: Protect unsent chat drafts with message limits and live window reports

Status: implemented

## Problem

A chat may contain a large pasted log, images or an explicitly selected skill. The desktop can hold unsaved content that Git cannot see. A different window reviewing a clean checkout must account for that work. A client can also lose a reply to a successful queue edit.

## Decision

Use the original message bounds before accepting a send or queue edit. Measure the encoded UTF-8 blocks, including escapes. The composer shows a size warning as the user edits a long draft. The daemon checks every client before creating a session for a first message or replacing an existing queue entry.

A text edit replaces the first text block in place. Explicit image and skill lists replace the corresponding selection. A retry that already matches stored content is unchanged. Other stale edits must leave the card alone. Validate images against the current chat and use the skill selection only while the message still mentions it.

Track workspaces with unsaved edits by live connection and reporting window. Keep only identifiers in memory. A replacement report updates one window. Disconnecting a socket clears its reports. Check for pending work again after Git inspection, before a reviewed removal.

## Alternatives considered

Counting visible characters misses escaping and multi-byte text. Merging a replacement draft field by field can retain deleted skill selections. A profile-wide set of workspaces lets one reporter clear another reporter's protection. Persisting it could keep closed windows active after a restart.

## Consequences

A user can shorten a draft or retry a lost save without changing the queued attachments. A person with two open desktops can finish editing in one while the other checks workspace status. Protection relies on current reports from connected clients. It does not recover unsaved content after an editor exits.
