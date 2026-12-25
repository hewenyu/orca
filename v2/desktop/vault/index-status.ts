import { tr } from '../i18n/language'
import { signal } from 'nsh'
import { record, errorText } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'
function phaseLabel(phase: unknown) {
  switch (phase) {
    case 'current':
      return tr('Up to date')
    case 'idle':
      return tr('Idle')
    case 'closed':
      return tr('Closed')
    case 'indexing':
      return tr('Indexing')
    case 'degraded':
      return tr('Partial index')
    default:
      return tr('Unknown')
  }
}
export function indexStatus(app: Desktop) {
  const indexed = signal(false)
  const indexSummary = signal('')
  const indexWarning = signal('')
  async function status(cancel: AbortSignal) {
    try {
      const reply = await app.client.call('aiVault.searchStatus', {}, 30000, cancel)
      if (!record(reply) || typeof reply.enabled !== 'boolean') {
        throw new Error(tr('Local index status unavailable.'))
      }
      if (cancel.aborted) {
        return
      }
      indexWarning.set('')
      indexed.set(reply.enabled)
      indexSummary.set(
        reply.enabled
          ? tr('{{count}} files indexed · {{phase}}', {
              count: Number(reply.filesIndexed) || 0,
              phase: phaseLabel(reply.phase)
            })
          : tr('Full-text search is off')
      )
      const failed = Number(reply.filesFailed)
      if (failed > 0) {
        indexWarning.set(tr('{{count}} files could not be indexed.', { count: failed }))
      }
    } catch (reason) {
      if (!cancel.aborted) {
        indexSummary.set('')
        indexed.set(false)
        indexWarning.set(errorText(reason))
      }
    }
  }

  return { indexed, indexSummary, indexWarning, status }
}
