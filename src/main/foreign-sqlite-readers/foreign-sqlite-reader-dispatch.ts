import type {
  ForeignSqliteReaderRequest,
  ForeignSqliteReaderResponse
} from './foreign-sqlite-reader-protocol'
import { readCodexStateThreadInfo } from './readers/codex-state-thread-info'
import { readCodexGoneRunRollout } from './readers/codex-gone-run-rollout'
import { readCodexThreadGoalStatus } from './readers/codex-thread-goal-status'
import { readCodexStateDbBackfillInWorker } from './readers/codex-state-db-backfill'
import { readCodexStateDbIndexedThreads } from '../codex/history/index/codex-state-db'

/** Structured-clone requests may carry unknown kinds despite the static type. */
export function handleForeignSqliteReaderRequest(
  request: ForeignSqliteReaderRequest
): ForeignSqliteReaderResponse | Promise<ForeignSqliteReaderResponse> {
  // Destructuring here preserves request narrowing through kind and exhaustiveness at never.
  const { id, kind } = request
  try {
    switch (kind) {
      case 'codexStateThreadInfo':
        return {
          id,
          ok: true,
          value: readCodexStateThreadInfo(request.dbPath, request.threadId)
        }
      case 'codexGoneRunRollout':
        return readCodexGoneRunRollout(request).then((value) => ({ id, ok: true, value }))
      case 'codexThreadGoalStatus':
        return {
          id,
          ok: true,
          value: readCodexThreadGoalStatus(
            request.codexHomePath,
            request.sqliteHomeEnv,
            request.threadId
          )
        }
      case 'codexStateDbBackfill':
        return {
          id,
          ok: true,
          value: readCodexStateDbBackfillInWorker(request)
        }
      case 'codexStateDbIndexedThreads':
        return {
          id,
          ok: true,
          value: readCodexStateDbIndexedThreads(
            request.codexHomePath,
            request.sqliteHomeEnv,
            request.threadIds
          )
        }
    }
    return unknownKind(id, kind)
  } catch (err) {
    return {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

// never makes new unhandled request kinds a compile error.
function unknownKind(id: number, kind: never): ForeignSqliteReaderResponse {
  return {
    id,
    ok: false,
    error: `Unknown foreign SQLite reader kind: ${String(kind)}`
  }
}
