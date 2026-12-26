# Agent Note: Keep history previews and full-text search separate

Status: implemented

## Problem

A forced history refresh wrote a full-text index while search was off. Clearing that index and opening history recreated it. Unrecognized logs could be indexed verbatim, including tool output.

## Decision

Keep the short preview available when search is off. Serialize opt-in changes, clearing and scans. Make the indexing mode part of the cache key so enabling search indexes unchanged conversations. Invalidate the previous derived cache once. Only extract user and assistant text for search.

Project the current conversation from the chat journal, stopping at the most recent context clear. Keep its workspace and chat ID on list rows and search hits. Validate the workspace on reveal. A legacy tab gets a stable ID without overwriting the rest of the session. A provider transcript may outlive the corresponding chat or be replaced by a rewind. Journal schema v9 retains the owned source identity so the scanner cannot relist those files as independent CLI sessions.

## Alternatives considered

- Hiding results in the search RPC still leaves copied transcript data on disk.
- Disabling history while search is off would remove browsing and opening chats.

## Consequences

The first scan rebuilds derived rows from local sources. Disabling search stops indexing. Clearing it removes derived rows without deleting the original conversations. The live daemon check opens history both before enabling and after clearing the index.
