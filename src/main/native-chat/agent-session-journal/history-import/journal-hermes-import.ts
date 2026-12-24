import type { JournalReplacementItem } from '../context-epochs/journal-epoch-replacement'
import type { JournalPayloadLimits } from '../item-lifecycle/journal-payload-bounds'

export async function prepareHermesImport(
  sessionId: string,
  _options: { filePath?: string; signal?: AbortSignal },
  _limits: JournalPayloadLimits,
  _retainedBytes: number
): Promise<
  { ok: true; items: JournalReplacementItem[]; sourceEmpty: boolean } | { ok: false; error: string }
> {
  return { ok: false, error: `Hermes transcript import is not supported for session ${sessionId}` }
}
