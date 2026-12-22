import type { Worker } from 'node:worker_threads'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { ForeignSqliteReaderClient } from './foreign-sqlite-reader-client'
import { FOREIGN_SQLITE_READER_ENTRY_FILENAME } from './foreign-sqlite-reader-entry-path'
import type {
  CodexGoneRunRolloutRead,
  CodexStateThreadInfo
} from './foreign-sqlite-reader-protocol'
import type { CodexStateDbBackfillRead } from './codex-state-db-backfill-result'
import type { CodexStateDbIndexedThreadsResult } from '../codex/history/index/codex-state-db'

function defaultWorkerFactory(): Worker {
  const workerPath = resolveWorkerThreadEntryPath(
    currentWorkerEntryLayout(__dirname),
    FOREIGN_SQLITE_READER_ENTRY_FILENAME
  )
  return spawnWorkerThread(workerPath, { name: 'orca-foreign-sqlite-reader' })
}

const sharedClient = new ForeignSqliteReaderClient({
  workerFactory: defaultWorkerFactory
})

export function readCodexStateThreadInfoFromWorker(
  dbPath: string,
  threadId: string
): Promise<CodexStateThreadInfo> {
  return sharedClient.readCodexStateThreadInfo(dbPath, threadId)
}

export function readCodexGoneRunRolloutFromWorker(
  codexHomePath: string,
  sqliteHomeEnv: string | null,
  threadId: string
): Promise<CodexGoneRunRolloutRead> {
  return sharedClient.readCodexGoneRunRollout({ codexHomePath, sqliteHomeEnv, threadId })
}

export function readCodexThreadGoalStatusFromWorker(
  codexHomePath: string,
  sqliteHomeEnv: string | null,
  threadId: string
): Promise<string | null> {
  return sharedClient.readCodexThreadGoalStatus(codexHomePath, sqliteHomeEnv, threadId)
}

/** Never falls back to a main-thread read: a worker that does not answer resolves null. */
export function readCodexStateDbBackfillFromWorker(
  request: { codexHomePath: string; sqliteHomeEnv: string | null; countSessions: boolean },
  generation: number
): Promise<CodexStateDbBackfillRead | null> {
  return sharedClient.readCodexStateDbBackfill(request, generation)
}

export function readCodexStateDbIndexedThreadsFromWorker(request: {
  codexHomePath: string
  sqliteHomeEnv: string | null
  threadIds: readonly string[]
}): Promise<CodexStateDbIndexedThreadsResult | null> {
  return sharedClient.readCodexStateDbIndexedThreads(request)
}
