import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeCodexStateDbBackfillStatus } from '../codex/history/index/codex-state-db-test-fixture'
import SyncDatabase from '../sqlite/sync-database'
import { inProcessWorker } from '../worker-threads/in-process-worker.test-fixture'
import { ForeignSqliteReaderClient } from './foreign-sqlite-reader-client'
import { handleForeignSqliteReaderRequest } from './foreign-sqlite-reader-dispatch'
import type { ForeignSqliteReaderRequest } from './foreign-sqlite-reader-protocol'

const WSL_HOME = '\\\\wsl.localhost\\Ubuntu\\home\\me\\.codex'

let hostHome: string
let client: ForeignSqliteReaderClient
beforeEach(() => {
  hostHome = mkdtempSync(join(tmpdir(), 'codex-state-db-lanes-'))
  writeCodexStateDbBackfillStatus(hostHome, 'complete')
  const worker = inProcessWorker<ForeignSqliteReaderRequest>(handleForeignSqliteReaderRequest)
  // A WSL read stuck on a saturated 9P never answers.
  worker.controls.hangsOn = (request) =>
    request.kind === 'codexStateDbBackfill' && request.codexHomePath === WSL_HOME
  client = new ForeignSqliteReaderClient({ workerFactory: worker.factory, log: () => {} })
})
afterEach(() => {
  client.dispose()
  rmSync(hostHome, { recursive: true, force: true })
})

const request = (codexHomePath: string) => ({
  codexHomePath,
  sqliteHomeEnv: null,
  countSessions: true
})

describe('Codex state DB reader lanes', () => {
  it('answers a host home while a WSL read hangs', async () => {
    const hung = client.readCodexStateDbBackfill(request(WSL_HOME), 0)
    await expect(client.readCodexStateDbBackfill(request(hostHome), 0)).resolves.toMatchObject({
      status: { kind: 'complete' },
      pending: 'not-pending'
    })
    client.dispose()
    await expect(hung).resolves.toBeNull()
  })

  it('reads a paused goal while the WSL history reader is stalled', async () => {
    const db = new SyncDatabase(join(hostHome, 'goals_1.sqlite'))
    db.exec(
      "CREATE TABLE thread_goals(thread_id, status); INSERT INTO thread_goals VALUES ('t', 'paused')"
    )
    db.close()

    const hung = client.readCodexStateDbBackfill(request(WSL_HOME), 0)
    await expect(client.readCodexThreadGoalStatus(hostHome, null, 't')).resolves.toBe('paused')
    client.dispose()
    await expect(hung).resolves.toBeNull()
  })
})
