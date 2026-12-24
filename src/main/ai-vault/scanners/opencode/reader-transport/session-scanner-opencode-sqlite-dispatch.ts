import {
  closeCachedAntigravitySummaryDb,
  queryCachedAntigravitySummaryTitles,
  queryCachedAntigravitySummaryWorkspaces
} from '../../antigravity/session-scanner-antigravity-summaries-db-cache'
import type {
  OpenCodeSqliteWorkerRequest,
  OpenCodeSqliteWorkerResponse
} from './session-scanner-opencode-sqlite-worker-protocol'

export async function handleOpenCodeSqliteRequest(
  request: OpenCodeSqliteWorkerRequest
): Promise<OpenCodeSqliteWorkerResponse> {
  try {
    if (request.kind === 'antigravity-summary-workspaces') {
      const value = queryCachedAntigravitySummaryWorkspaces(request.dbPath, request.conversationIds)
      return { id: request.id, ok: true, value }
    }
    if (request.kind === 'antigravity-summary-workspaces-close') {
      closeCachedAntigravitySummaryDb(request.dbPath)
      return { id: request.id, ok: true, value: null }
    }
    if (request.kind === 'antigravity-summary-titles') {
      const value = queryCachedAntigravitySummaryTitles(request.dbPath, request.conversationIds)
      return { id: request.id, ok: true, value }
    }
    if (request.kind === 'stored-session-ids') {
      return { id: request.id, ok: true, value: [] }
    }
    if (request.kind === 'hermes-exists') {
      return { id: request.id, ok: true, value: { exists: false } }
    }
    if (request.kind === 'list') {
      return { id: request.id, ok: true, value: { candidates: [], issues: [] } }
    }
    throw new Error('Unsupported OpenCode SQLite request')
  } catch (err) {
    return { id: request.id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
