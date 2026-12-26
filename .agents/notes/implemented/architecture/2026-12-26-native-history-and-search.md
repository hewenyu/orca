# Agent Note: Keep history previews and full-text search separate

Status: implemented

## Problem

A forced history refresh wrote a full-text index while search was off. Clearing that index and opening history recreated it. Unrecognized logs could be indexed verbatim, including tool output.

## Decision

Keep the short preview available when search is off. Serialize opt-in changes, clearing and scans. Make the indexing mode part of the cache key so enabling search indexes unchanged conversations. Invalidate the previous derived cache once. Only extract user and assistant text for search.

Project the current conversation from the chat journal, stopping at the most recent context clear. Keep its workspace and chat ID on list rows and search hits. Validate the workspace on reveal. A legacy tab gets a stable ID without overwriting the rest of the session. A provider transcript may outlive the corresponding chat or be replaced by a rewind. Journal schema v9 retains the owned source identity so the scanner cannot relist those files as independent CLI sessions.

Group agy transcripts by the conversation's logs directory. Prefer full text, then compact text, then one naturally sorted chunk series. Invalidate stale requests on changes to any copy. Only standalone transcript sets have an in-app delete action. Leave homes with provider databases, presence records, annotations or extra conversation files to the provider.

An independent CLI conversation has a different identity. Resolve the provider, session ID and source file together. Use the current file stamp before reading, resuming or deleting a transcript. Codex owns rollout deletion. Keep its real home separate from a configured home. Only the agy CLI origin accepts a native conversation ID. Other agy origins require explicit inclusion and their desktop continuation uses a transcript reference.

An agy request can use either USER_INPUT or REQUEST. Keep literal role labels inside code fences. For transcript display, remove recognized user turn echoes, retain text after the model line and stop at the marker for an invented user turn. Only apply the marker rule to imported legacy agy replies in the Node journal. Keep native ACP messages intact.

Parse message records as a stream. Only user and assistant text contributes to previews or handoffs. A Codex paginated rollout uses item_completed events and can capitalize the assistant Text block. The latest six messages supply previews. The search excerpt keeps a bounded suffix, and the handoff marks omitted text.

A Node domain journal can describe a different runtime and provider handle. Show a closed, checkpointed copy as read-only history. Keep the copied database and the derived search cache separate. Only local rows in the current epoch after the latest clear count. Match the original treatment of hidden messages, forgotten chats and streamed text tails. An immutable SQLite URI prevents normal read-only WAL opens from creating sidecars. The bundled SQLite needs JSON expressions in the Node schema. Restrict queries to reads and the two functions used by the clear boundary.

Keep the session row and its text index entry in one transaction. A failed text write must leave the previous file stamp in place so the next scan can retry. A stable integer key lets SQLite update and remove the associated text directly. Rebuild only the derived tables when this key changes. Preserve the search setting and original chat files.

A Claude project can change during a conversation. Prefer the first recorded directory whose encoded name matches the transcript folder. If no match exists, keep the first directory. Compare original and composed Unicode spellings and both long folder formats. Always pass the original recorded spelling to the CLI. Skip only synthetic repair messages with the placeholder text and no usage, error or local command.

## Alternatives considered

- Hiding results in the search RPC still leaves copied transcript data on disk.
- Disabling history while search is off would remove browsing and opening chats.

## Consequences

The first scan rebuilds derived rows from local sources. Disabling search stops indexing. Clearing it removes derived rows without deleting the original conversations. The live daemon check opens history both before enabling and after clearing the index.
