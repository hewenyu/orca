import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import type {
  MailSourceMessage,
  StructuredMailProvenanceCache
} from '../../../../orchestration/mailbox/structured-mail/structured-mail-source'

export type CheckMailAudience = 'conversation' | 'orca'

export type AudienceMetaRow = MailSourceMessage & { sequence: number }

export const AUDIENCE_META_COLUMNS =
  'id, sequence, from_handle, run_id, type, payload, answer_sender_snapshot, created_at, thread_id'

export function resolveCheckMailAudience(
  _runtime: OrcaRuntimeService,
  _sessionId: string | undefined
): CheckMailAudience | null {
  return null
}

export function classifyAudienceBatch(_args: {
  db: OrchestrationDb
  mailboxHandle: string
  sessionId: string
  senderSnapshot: ReturnType<OrcaRuntimeService['orchestrationSenderNames']['snapshotReader']>
  provenanceCache: StructuredMailProvenanceCache
  messages: readonly MailSourceMessage[]
}): Map<string, boolean> {
  return new Map()
}
