import { signal } from 'nsh'
import { record, errorText } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'
export function indexStatus(app: Desktop) {
  const indexed = signal(false)
  const indexSummary = signal('')
  const indexWarning = signal('')
  async function status(cancel: AbortSignal) {
    try {
      const reply = await app.client.call('aiVault.searchStatus', {}, 30000, cancel)
      if (!record(reply) || typeof reply.enabled !== 'boolean') {
        throw new Error('Local index status unavailable.')
      }
      if (cancel.aborted) {
        return
      }
      indexed.set(reply.enabled)
      indexSummary.set(
        reply.enabled
          ? `${Number(reply.filesIndexed) || 0} files indexed · ${String(reply.phase)}`
          : 'Full-text search is off'
      )
      const failed = Number(reply.filesFailed)
      if (failed > 0) {
        indexWarning.set(`${failed} files could not be indexed.`)
      }
    } catch (reason) {
      if (!cancel.aborted) {
        indexed.set(false)
        indexWarning.set(errorText(reason))
      }
    }
  }

  return { indexed, indexSummary, indexWarning, status }
}
