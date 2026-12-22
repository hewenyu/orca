import { isMainThread, parentPort } from 'node:worker_threads'
import { spawnWorkerThread } from '../../../worker-threads/worker-thread-spawn'
import {
  closeCachedAntigravitySummaryDb,
  queryCachedAntigravitySummaryTitles,
  queryCachedAntigravitySummaryWorkspaces
} from './session-scanner-antigravity-summaries-db-cache'
import type {
  AntigravitySummaryWorkspacesRequest,
  AntigravitySummaryWorkspacesCloseRequest,
  AntigravitySummaryTitlesRequest,
  OpenCodeSqliteWorkerResponse
} from '../opencode/reader-transport/session-scanner-opencode-sqlite-worker-protocol'
import {
  createOpenCodeSqliteLineDecoder,
  encodeOpenCodeSqliteFrame,
  OPENCODE_SQLITE_PROCESS_MAX_TIMEOUT_MS,
  OPENCODE_SQLITE_REQUEST_MAX_BYTES,
  OPENCODE_SQLITE_RESPONSE_MAX_BYTES
} from '../opencode/reader-transport/session-scanner-opencode-sqlite-process-framing'

type SummaryRequest = (
  | AntigravitySummaryWorkspacesRequest
  | AntigravitySummaryWorkspacesCloseRequest
  | AntigravitySummaryTitlesRequest
) & { timeoutMs?: number }

// The guest process only accepts read-only agy summary queries from the local session indexer.
function validRequest(value: unknown): value is SummaryRequest {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('id' in value) ||
    !Number.isSafeInteger(value.id) ||
    !('kind' in value) ||
    !('dbPath' in value) ||
    typeof value.dbPath !== 'string' ||
    !value.dbPath.startsWith('/') ||
    !value.dbPath.endsWith('/conversation_summaries.db') ||
    ('timeoutMs' in value &&
      (typeof value.timeoutMs !== 'number' ||
        !Number.isFinite(value.timeoutMs) ||
        value.timeoutMs <= 0))
  ) {
    return false
  }
  return (
    value.kind === 'antigravity-summary-workspaces-close' ||
    ((value.kind === 'antigravity-summary-workspaces' ||
      value.kind === 'antigravity-summary-titles') &&
      'conversationIds' in value &&
      Array.isArray(value.conversationIds) &&
      value.conversationIds.every((id) => typeof id === 'string'))
  )
}

function readSummary(request: SummaryRequest): OpenCodeSqliteWorkerResponse {
  const { id, dbPath } = request
  try {
    if (request.kind === 'antigravity-summary-workspaces-close') {
      closeCachedAntigravitySummaryDb(dbPath)
      return { id, ok: true, value: null }
    }
    const read =
      request.kind === 'antigravity-summary-titles'
        ? queryCachedAntigravitySummaryTitles
        : queryCachedAntigravitySummaryWorkspaces
    return { id, ok: true, value: read(dbPath, request.conversationIds) }
  } catch (error) {
    return { id, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

if (!isMainThread) {
  const port = parentPort
  if (!port) {
    throw new Error('Missing agy history process worker port.')
  }
  port.on('message', (request: SummaryRequest) => {
    const response = readSummary(request)
    try {
      port.postMessage(encodeOpenCodeSqliteFrame(response, OPENCODE_SQLITE_RESPONSE_MAX_BYTES))
    } catch {
      port.postMessage(
        `${JSON.stringify({
          id: request.id,
          ok: false,
          error: 'agy history response exceeds its byte limit.'
        })}\n`
      )
    }
  })
} else {
  // Keep stdin and the hard deadline responsive while SQLite blocks its worker.
  const worker = spawnWorkerThread(__filename, { name: 'yueban-agy-history' })
  let activeId: number | null = null
  let deadline: ReturnType<typeof setTimeout> | undefined
  const stop = (code: number): never => process.exit(code)
  worker.on('error', () => stop(1))
  worker.on('exit', () => stop(1))
  worker.on('message', (line: string) => {
    clearTimeout(deadline)
    activeId = null
    process.stdout.write(line)
  })
  const decode = createOpenCodeSqliteLineDecoder(OPENCODE_SQLITE_REQUEST_MAX_BYTES, (line) => {
    const request: unknown = JSON.parse(line)
    if (!validRequest(request) || activeId !== null) {
      return stop(1)
    }
    activeId = request.id
    deadline = setTimeout(
      () => stop(124),
      Math.min(request.timeoutMs ?? 30_000, OPENCODE_SQLITE_PROCESS_MAX_TIMEOUT_MS)
    )
    worker.postMessage(request)
  })
  process.stdin.on('data', (chunk: Buffer) => {
    try {
      decode(chunk)
    } catch {
      stop(1)
    }
  })
  process.stdin.on('end', () => stop(0))
  process.stdin.on('error', () => stop(1))
  process.stdout.on('error', () => stop(1))
}
