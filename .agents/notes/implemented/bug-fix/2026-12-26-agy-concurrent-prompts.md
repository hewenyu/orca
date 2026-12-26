# Agent Note: Follow agy model steps instead of closing a turn on the first prompt result

Status: implemented

## Problem

agy 1.6.4 can answer an earlier ACP `session/prompt` with `end_turn` while still streaming that prompt's reply. With several immediate instructions it can do this repeatedly before the next model call. Closing the turn on that response truncates the visible reply, releases the queue early and loses the identity of later requests.

## Decision

Serialize prompt submission and incoming ACP frames within each chat. Track the first request and subsequent prompt IDs. Keep the earlier result until the next step starts or the last response settles the group. Do not send a cancellation to steer.

Model usage after output can mark a step boundary. A first usage report before any output does not. agy 1.6.4 can also omit the usage report between two numbered messages. A new numbered reply after the previous prompt yielded separates those replies. Finishing an existing tool alone never starts another step.

Publish the end of one turn, the start of the next and the updated message scopes after a single SQLite commit. Open a turn for the first instruction and join later instructions read together to it. Keep the submission time and sequence for receipts. Move the promoted message rows after the previous reply so a fork or rewind at that reply cannot include the new prompt. Preserve earlier tool scopes through the last response, including any missing tool result. Leave the session busy across the boundary. A refusal before reading an instruction rejects only that submission. Stop and disconnect must settle pending submissions even if no new step starts.

Even without an immediate instruction, one prompt can yield multiple named replies. When a model connection drops, agy 1.6.4 can emit a fragment and a replacement with distinct message IDs. Keep separate streams within the turn. Assign local rows as IDs first appear, including when a held warning proves to be quoted text. A repeated ID in a later turn starts a fresh row.

## Alternatives considered

- Queue all follow-ups. This prevents the model from reading an immediate correction while the current prompt is active.
- Send a cancel before a second prompt. This can abort a running tool or lose the end of a response.
- Start a fresh turn on every successful write. The provider may reject the instruction or answer multiple submissions together.

## Consequences

An earlier request can stay pending after its transport response has arrived. Numbered messages and step updates supply evidence about when an instruction was read. Without a distinct boundary, a final successful response settles the remaining instructions in the current turn.
