import type { JournalPayloadLimits } from '../item-lifecycle/journal-payload-bounds'
import type { RecordIdImportResult } from './journal-record-id-import'

export async function prepareKimiImport(
  sessionId: string,
  _options: { filePath?: string; signal?: AbortSignal },
  _limits: JournalPayloadLimits,
  _retainedBytes: number
): Promise<RecordIdImportResult> {
  return { ok: false, error: `Kimi transcript import is not supported for session ${sessionId}` }
}
