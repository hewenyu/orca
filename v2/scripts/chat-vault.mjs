import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

async function transcript(path, rows) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`)
}

export async function verifyVaultPrivacy(app, home) {
  const { cwd, call } = app
  const dir = join(home, '.claude', 'projects', 'privacy')
  const sessionId = randomUUID()
  await transcript(join(dir, `${sessionId}.jsonl`), [
    { type: 'user', sessionId, cwd, message: { content: 'SunshineIndexAsk' } },
    { type: 'assistant', sessionId, cwd, message: { content: 'SunshineIndexReply' } }
  ])
  await transcript(join(dir, `${randomUUID()}.jsonl`), [
    { type: 'user', cwd, message: { content: [{ type: 'tool_result', content: 'HiddenTool' }] } },
    { type: 'internal', cwd, debug: 'HiddenInternal' }
  ])
  const status = () => call('aiVault.searchStatus')
  const list = () => call('aiVault.listSessions', { force: true, unlimited: true })
  const search = async (query) =>
    (await call('aiVault.searchSessions', { query, scope: 'conversation' })).hits
  assert.equal((await status()).enabled, false)
  assert.ok((await list()).sessions.some((entry) => entry.sessionId === sessionId))
  assert.equal((await status()).indexedSessions, 0)
  try {
    await call('aiVault.setSearchEnabled', { enabled: true })
    for (const query of ['SunshineIndexAsk', 'SunshineIndexReply']) {
      assert.equal((await search(query))[0]?.sessionId, sessionId)
    }
    for (const query of ['HiddenTool', 'HiddenInternal']) {
      assert.deepEqual(await search(query), [])
    }
  } finally {
    await call('aiVault.setSearchEnabled', { enabled: false })
    assert.equal((await call('aiVault.clearSearchIndex')).ok, true)
  }
  await list()
  assert.equal((await status()).indexedSessions, 0)
  console.log('PASS browsing history keeps search off and opted-in indexing excludes tool logs')
}
