import type {
  AgentSessionSubscribeEvent,
  AgentSessionHistoryResult,
  AgentSessionSlashCommand
} from '../../../src/shared/agent-session/agent-session-wire'
import type { AgentSessionQueuedMessageEditHoldResult } from '../../../src/shared/agent-session/requests/agent-session-queued-message-wire'
import type { AgentSessionCurrentRequestsPiece } from '../../../src/shared/agent-session/requests/agent-session-current-requests-wire'
import { AGENT_SESSION_CURRENT_REQUESTS_CLIENT_CAPABILITY } from '../../../src/shared/agent-session/requests/agent-session-current-requests-capability'
import type { AgentSessionOptionsResult } from '../../../src/shared/agent-session/options/protocol/agent-session-options-result'
import type { AgentSessionModelCatalogResult } from '../../../src/shared/agent-session/agent-session-model-catalog-wire'
import { record } from '../shell/records'

// Validate the session and frame shape before handing the trusted local daemon's
// versioned journal records to the shared reducer, including append-only batches.
function cursor(value: unknown) {
  return record(value) && typeof value.epoch === 'string' && Number.isSafeInteger(value.sequence)
}
function rows(value: Record<string, unknown>) {
  return (
    Array.isArray(value.items) &&
    Array.isArray(value.submissions) &&
    Array.isArray(value.removedItemIds)
  )
}
function page(value: unknown, sessionId: string) {
  return (
    record(value) &&
    value.sessionId === sessionId &&
    typeof value.epoch === 'string' &&
    rows(value) &&
    record(value.window) &&
    cursor(value.window.nextCursor)
  )
}
export function isEvent(value: unknown, sessionId: string): value is AgentSessionSubscribeEvent {
  if (!record(value)) {
    return false
  }
  if (value.type === 'end') {
    return true
  }
  if (value.sessionId !== sessionId) {
    return false
  }
  if (value.type === 'batch') {
    return record(value.batch) && rows(value.batch) && cursor(value.batch.cursor)
  }
  return (
    (value.type === 'snapshot' || value.type === 'reset') &&
    Number.isSafeInteger(value.fence) &&
    page(value.page, sessionId)
  )
}
export function isHistory(value: unknown, sessionId: string): value is AgentSessionHistoryResult {
  return record(value) && value.ok === true && page(value.page, sessionId)
}
export function isPiece(
  value: unknown,
  sessionId: string
): value is AgentSessionCurrentRequestsPiece {
  if (!record(value) || !record(value.marker)) {
    return false
  }
  const { marker } = value
  return (
    marker.contract === AGENT_SESSION_CURRENT_REQUESTS_CLIENT_CAPABILITY &&
    marker.sessionId === sessionId &&
    typeof marker.version === 'string' &&
    typeof marker.epoch === 'string' &&
    typeof marker.owner === 'string' &&
    typeof marker.publisher === 'string' &&
    Number.isSafeInteger(marker.revision) &&
    typeof value.json === 'string' &&
    (value.nextCursor === null || Number.isSafeInteger(value.nextCursor))
  )
}
export function isHold(value: unknown): value is AgentSessionQueuedMessageEditHoldResult {
  if (!record(value) || typeof value.status !== 'string') {
    return false
  }
  if (value.status === 'held') {
    return (
      typeof value.fingerprint === 'string' &&
      Number.isFinite(value.leaseDurationMs) &&
      Number.isFinite(value.remainingMs)
    )
  }
  return ['released', 'expired', 'changed', 'gone', 'not-editable'].includes(value.status)
}
export function isCommand(value: unknown): value is AgentSessionSlashCommand {
  return (
    record(value) &&
    typeof value.name === 'string' &&
    (value.kind === 'command' || value.kind === 'skill') &&
    (value.path === undefined || typeof value.path === 'string') &&
    (value.description === undefined || typeof value.description === 'string')
  )
}
function choices(rows: unknown) {
  return (
    Array.isArray(rows) &&
    rows.every(
      (item) => record(item) && typeof item.value === 'string' && typeof item.label === 'string'
    )
  )
}
function models(rows: unknown) {
  return (
    Array.isArray(rows) &&
    rows.every(
      (item) =>
        record(item) &&
        typeof item.id === 'string' &&
        typeof item.label === 'string' &&
        typeof item.isDefault === 'boolean' &&
        choices(item.efforts) &&
        (item.chatEfforts === undefined || choices(item.chatEfforts))
    )
  )
}
export function isOptions(value: unknown): value is AgentSessionOptionsResult {
  return record(value) && record(value.current) && models(value.models)
}
export function isCatalog(value: unknown): value is AgentSessionModelCatalogResult {
  return (
    record(value) &&
    (value.origin === 'unknown' ||
      ((value.origin === 'probe' || value.origin === 'live-session') &&
        models(value.models) &&
        typeof value.fetchedAt === 'number'))
  )
}
