import assert from 'node:assert/strict'
import { historyRow, results, sessions } from '../desktop/vault/records.ts'
import { eventually } from './chat-fixture.mjs'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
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
    const { dbPath } = await status()
    assert.equal(dbPath, join(home, '.sunshine', 'ai-vault.db'))
    const db = new DatabaseSync(dbPath)
    try {
      const messages = () =>
        db.prepare('SELECT message_count FROM vault_sessions WHERE session_id=?').get(sessionId)
          .message_count
      db.exec('ALTER TABLE vault_fts RENAME TO unavailable')
      try {
        const next = {
          type: 'assistant',
          sessionId,
          cwd,
          message: { content: 'SunshineRecoveredReply' }
        }
        await appendFile(join(dir, `${sessionId}.jsonl`), `${JSON.stringify(next)}\n`)
        await list()
        assert.equal(messages(), 2)
      } finally {
        db.exec('ALTER TABLE unavailable RENAME TO vault_fts')
      }
      await list()
      assert.equal(messages(), 3)
      assert.equal((await search('SunshineRecoveredReply'))[0]?.sessionId, sessionId)
      console.log('PASS interrupted full-text update rolls back the cursor and retries on refresh')
    } finally {
      db.close()
    }
  } finally {
    await call('aiVault.setSearchEnabled', { enabled: false })
    assert.equal((await call('aiVault.clearSearchIndex')).ok, true)
  }
  await list()
  assert.equal((await status()).indexedSessions, 0)
  console.log('PASS browsing history keeps search off and opted-in indexing excludes tool logs')
}

export async function verifyNativeHistory(app) {
  const { cwd, call, worktree } = app
  const listing = async () => {
    const response = await call('aiVault.listSessions', { force: true, scopePaths: [cwd] })
    return sessions(response.sessions, [cwd])
  }
  const search = async (query, agent) => {
    const response = await call('aiVault.searchSessions', {
      query,
      scope: 'conversation',
      freshness: 'wait-until-current',
      filters: { agents: [agent], scopePaths: [cwd], sort: 'relevance' }
    })
    return results(response, [], [cwd]).matches
  }
  await call('aiVault.setSearchEnabled', { enabled: true })
  try {
    for (const agent of ['claude', 'codex', 'antigravity']) {
      const chat = await app.create(agent)
      const { sessionId } = chat
      const owner = { sessionId, workspaceId: worktree.slice(3) }
      const first = 'HistoryOpeningProbe'
      const second = '后续提问 HistoryLastProbe'
      await chat.done(await chat.send(first))
      const last = await chat.send(second)
      await chat.done(last)
      const row = (await listing()).find((r) => r.sessionId === sessionId)
      assert.ok(row)
      assert.deepEqual(historyRow(row).structured, owner)
      assert.equal(row.messageCount, 4)
      assert.equal(row.previewMessages.length, 4)
      assert.equal(historyRow(row).excerpt, second)
      for (const term of ['HistoryLastProbe', '后续提问']) {
        const matches = await search(term, agent)
        assert.deepEqual(
          matches.map((hit) => hit.structured),
          [owner]
        )
      }
      const reveal = await app.session('reveal', { sessionId })
      assert.equal(reveal.ok, true)
      assert.equal(reveal.workspaceId, owner.workspaceId)
      assert.equal(reveal.agent, agent)
      assert.equal(reveal.tabId, chat.result.value.tabId)
      const args = { agent, sessionId, filePath: row.filePath }
      assert.equal((await call('aiVault.getFirstUserPrompt', args)).prompt, first)
      const handoff = await call('aiVault.prepareSessionHandoffPrompt', args)
      assert.ok(handoff.full.includes(first) && handoff.focused.includes(second))
      assert.equal((await call('aiVault.deleteSession', args)).outcome, 'refused')
      const epoch = (await chat.history()).epoch
      const rewind = await chat.mutate('rewind', { itemId: last, expectedEpoch: epoch })
      assert.equal(rewind.ok, true)
      await eventually(() => chat.current().epoch !== epoch, 'history rewound')
      assert.deepEqual(await search('HistoryLastProbe', agent), [])
      assert.equal((await search(first, agent)).length, 1)
      if (agent === 'codex') {
        assert.equal((await chat.mutate('conversationCommand', { command: 'clear' })).ok, true)
        assert.deepEqual(await search(first, agent), [])
      }
      await chat.stop()
      assert.equal((await app.session('delete', { sessionId })).ok, true)
      assert.ok(!(await listing()).some((r) => r.sessionId === sessionId))
      assert.deepEqual(await search(first, agent), [])
      console.log(
        'PASS',
        agent,
        'history previews, Unicode search, owner, reveal, rewind and deletion'
      )
    }
  } finally {
    await call('aiVault.setSearchEnabled', { enabled: false })
    await call('aiVault.clearSearchIndex')
  }
}
