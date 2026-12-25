import type { RuntimeRpcClient } from '../runtime'
import { record } from '../shell/records'
import { tr } from '../i18n/language'

export async function toolOutput(
  client: RuntimeRpcClient,
  sessionId: string,
  itemId: string,
  signal?: AbortSignal
) {
  const reply = await client.call('agentSession.item', { sessionId, itemId }, 30000, signal)
  const item = record(reply) ? reply.item : null
  const entry = record(item) && item.itemId === itemId && record(item.body) ? item.body : null
  const payload =
    entry?.kind === 'diff' ? entry.patch : entry?.kind === 'tool-call' ? entry.output : null
  if (!record(payload) || typeof payload.head !== 'string') {
    throw new Error(tr('Tool output is no longer available.'))
  }
  return { id: itemId, text: payload.head, partial: payload.truncated === true }
}
