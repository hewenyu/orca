import { parseWslUncPath } from '../../shared/file-access/wsl-paths'
import * as presence from './foreign-sqlite-presence'
import { ForeignSqliteReaderLane, whenAbsent } from './foreign-sqlite-reader-lane'
import {
  codexStateDbBackfillReadFailure,
  codexStateDbIndexedThreadsReadFailure,
  parseCodexStateDbBackfillRead,
  parseCodexStateDbIndexedThreadsRead,
  type CodexStateDbBackfillRead
} from './codex-state-db-backfill-result'
import type { CodexStateDbIndexedThreadsResult } from '../codex/history/index/codex-state-db'
import {
  parseCodexGoneRunRolloutRead,
  type CodexGoneRunRolloutRead,
  type CodexGoneRunRolloutQuery,
  parseCodexStateThreadInfo,
  parseCodexThreadGoalStatus,
  type CodexStateThreadInfo,
  type CodexThreadGoalStatusRead
} from './foreign-sqlite-reader-protocol'

// Foreign SQLite opens can block on WAL rebuilds; isolate each reader so slow databases cannot stall main or peers.

export class ForeignSqliteReaderClient {
  private readonly codexStateThreadInfo: ForeignSqliteReaderLane<CodexStateThreadInfo>
  private readonly codexGoneRunRollout: ForeignSqliteReaderLane<CodexGoneRunRolloutRead>
  private readonly codexThreadGoalStatus: ForeignSqliteReaderLane<CodexThreadGoalStatusRead>
  // Separate lanes (and workers): one hung 9P read must not queue host-home reads behind it.
  private readonly codexStateDbBackfillWsl: ForeignSqliteReaderLane<CodexStateDbBackfillRead>
  private readonly codexStateDbBackfillHost: ForeignSqliteReaderLane<CodexStateDbBackfillRead>
  private readonly codexStateDbIndexedThreadsWsl: ForeignSqliteReaderLane<CodexStateDbIndexedThreadsResult>
  private readonly codexStateDbIndexedThreadsHost: ForeignSqliteReaderLane<CodexStateDbIndexedThreadsResult>
  private indexedThreadsSeq = 0

  constructor(options: Parameters<typeof ForeignSqliteReaderLane.settingsFactory>[0]) {
    const settings = ForeignSqliteReaderLane.settingsFactory(options)
    this.codexStateThreadInfo = new ForeignSqliteReaderLane(
      'codexStateThreadInfo',
      parseCodexStateThreadInfo,
      () => ({ ok: false, error: 'Could not read Codex state database.' }),
      settings('codexStateThreadInfo')
    )
    this.codexThreadGoalStatus = new ForeignSqliteReaderLane(
      'codexThreadGoalStatus',
      parseCodexThreadGoalStatus,
      () => ({ status: null }),
      { ...settings('codexThreadGoalStatus'), deadlineIncludesQueue: true }
    )
    this.codexGoneRunRollout = new ForeignSqliteReaderLane(
      'codexGoneRunRollout',
      parseCodexGoneRunRolloutRead,
      () => ({ status: 'unavailable' }),
      { ...settings('codexGoneRunRollout'), deadlineIncludesQueue: true }
    )
    const backfillLane = () =>
      new ForeignSqliteReaderLane(
        'codexStateDbBackfill',
        parseCodexStateDbBackfillRead,
        codexStateDbBackfillReadFailure,
        settings('codexStateDbBackfill')
      )
    this.codexStateDbBackfillWsl = backfillLane()
    this.codexStateDbBackfillHost = backfillLane()
    const indexedThreadsLane = () =>
      new ForeignSqliteReaderLane(
        'codexStateDbIndexedThreads',
        parseCodexStateDbIndexedThreadsRead,
        codexStateDbIndexedThreadsReadFailure,
        settings('codexStateDbIndexedThreads')
      )
    this.codexStateDbIndexedThreadsWsl = indexedThreadsLane()
    this.codexStateDbIndexedThreadsHost = indexedThreadsLane()
  }

  dispose(): void {
    this.codexStateThreadInfo.dispose()
    this.codexThreadGoalStatus.dispose()
    this.codexGoneRunRollout.dispose()
    this.codexStateDbBackfillWsl.dispose()
    this.codexStateDbBackfillHost.dispose()
    this.codexStateDbIndexedThreadsWsl.dispose()
    this.codexStateDbIndexedThreadsHost.dispose()
  }

  readCodexStateThreadInfo(dbPath: string, threadId: string): Promise<CodexStateThreadInfo> {
    return this.codexStateThreadInfo.read(
      JSON.stringify([dbPath, threadId]),
      (id) => ({ id, kind: 'codexStateThreadInfo', dbPath, threadId }),
      whenAbsent<CodexStateThreadInfo>(() => presence.sqliteDatabaseAbsent(dbPath), {
        ok: true,
        rolloutPath: null,
        children: []
      })
    )
  }

  readCodexGoneRunRollout(query: CodexGoneRunRolloutQuery): Promise<CodexGoneRunRolloutRead> {
    const key = JSON.stringify([query.codexHomePath, query.sqliteHomeEnv, query.threadId])
    return this.codexGoneRunRollout.read(key, (id) => ({
      id,
      kind: 'codexGoneRunRollout',
      ...query
    }))
  }

  readCodexThreadGoalStatus(
    codexHomePath: string,
    sqliteHomeEnv: string | null,
    threadId: string
  ): Promise<string | null> {
    const key = JSON.stringify([codexHomePath, sqliteHomeEnv, threadId])
    return this.codexThreadGoalStatus
      .read(
        key,
        (id) => ({
          id,
          kind: 'codexThreadGoalStatus',
          codexHomePath,
          sqliteHomeEnv,
          threadId
        }),
        whenAbsent(() => presence.codexGoalsAbsent(codexHomePath, sqliteHomeEnv), { status: null })
      )
      .then((result) => result.status)
  }

  /** Null when the worker did not answer (timeout, crash); a read error is an 'unreadable' status. */
  readCodexStateDbBackfill(
    request: { codexHomePath: string; sqliteHomeEnv: string | null; countSessions: boolean },
    generation: number
  ): Promise<CodexStateDbBackfillRead | null> {
    // The generation keeps a read started after a forget from joining an older one in flight.
    const key = JSON.stringify([request, generation])
    const lane = parseWslUncPath(request.codexHomePath)
      ? this.codexStateDbBackfillWsl
      : this.codexStateDbBackfillHost
    return lane
      .readWithStatus(
        key,
        (id) => ({ id, kind: 'codexStateDbBackfill', ...request }),
        whenAbsent(() => presence.codexStateAbsent(request), {
          status: { kind: 'missing' },
          pending: request.countSessions ? 'not-pending' : null
        })
      )
      .then((result) => (result.ok ? result.value : null))
  }

  /** Null when the worker did not answer (timeout, crash). */
  readCodexStateDbIndexedThreads(request: {
    codexHomePath: string
    sqliteHomeEnv: string | null
    threadIds: readonly string[]
  }): Promise<CodexStateDbIndexedThreadsResult | null> {
    // Unique key avoids stringifying large threadId arrays or coalescing distinct heal passes.
    const key = `${request.codexHomePath}\0${++this.indexedThreadsSeq}`
    const lane = parseWslUncPath(request.codexHomePath)
      ? this.codexStateDbIndexedThreadsWsl
      : this.codexStateDbIndexedThreadsHost
    return lane
      .readWithStatus(
        key,
        (id) => ({ id, kind: 'codexStateDbIndexedThreads', ...request }),
        whenAbsent(() => presence.codexStateAbsent(request), { kind: 'missing' })
      )
      .then((result) => (result.ok ? result.value : null))
  }
}
