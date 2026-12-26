import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { historyRow, sessions } from '../desktop/vault/records.ts'

function seed(path, cwd, sessionId) {
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE agent_session_records(session_id, record_json,
        provider TEXT AS (json_extract(record_json,'$.provider')));
      CREATE TABLE agent_session_store_meta(key, value);
      CREATE TABLE journal_chat_state(session_id, epoch, last_activity_at);
      CREATE TABLE journal_items(session_id, epoch, item_id, hidden, root, kind,
        message_role, sequence, ordinal, context_clear, payload_json);
      CREATE TABLE journal_text_tail(session_id,epoch,item_id,seq,text);
    `)
    const record = {
      sessionId,
      provider: 'codex',
      launchDirectory: cwd,
      location: { executionHostId: 'local' }
    }
    db.prepare('INSERT INTO agent_session_records(session_id, record_json) VALUES(?,?)').run(
      sessionId,
      JSON.stringify(record)
    )
    db.prepare('INSERT INTO journal_chat_state VALUES(?,?,?)').run(sessionId, 'current', Date.now())
    const insert = db.prepare('INSERT INTO journal_items VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    const add = (index, role, text, epoch = 'current', hidden = 0, root = 1, clear = 0) => {
      const itemId = `msg${index}`
      const blocks = [
        { type: 'text', text },
        { type: 'tool_result', text: 'ArchiveSecret' }
      ]
      const payload = {
        itemId,
        revision: 3,
        observedAt: Date.now(),
        body: { kind: 'message', role, blocks }
      }
      insert.run(
        sessionId,
        epoch,
        itemId,
        hidden,
        root,
        'message',
        role,
        index,
        index,
        clear,
        JSON.stringify(payload)
      )
    }
    add(1, 'user', 'ArchiveSecret before clear')
    add(2, 'user', 'ArchiveSecret clear', 'current', 0, 1, 1)
    add(3, 'user', 'ArchiveSecret hidden', 'current', 1)
    add(4, 'assistant', 'ArchiveSecret child', 'current', 0, 0)
    add(5, 'user', 'ArchiveSecret stale', 'old')
    add(6, 'user', 'ArchiveOpening 中文')
    add(7, 'assistant', 'Archive')
    const tail = db.prepare('INSERT INTO journal_text_tail VALUES(?,?,?,?,?)')
    tail.run(sessionId, 'current', 'msg7', 3, 'ArchiveSecret')
    tail.run(sessionId, 'current', 'msg7', 4, 'Answer')
  } finally {
    db.close()
  }
}

export async function verifyNodeHistory({ call, cwd }, profile) {
  const filePath = join(profile, 'agent-session-domain.db')
  const sessionId = randomUUID()
  const args = { agent: 'codex', sessionId, filePath }
  seed(filePath, cwd, sessionId)
  const source = await readFile(filePath)
  const list = async () =>
    sessions(
      (await call('aiVault.listSessions', { scopePaths: [cwd], unlimited: true })).sessions,
      [cwd]
    ).filter((row) => row.filePath === filePath)
  const search = async (query) =>
    (await call('aiVault.searchSessions', { query, scope: 'conversation' })).hits
  const rows = await list()
  assert.equal(rows.length, 1)
  const [row] = rows
  assert.equal(row.legacyJournal, true)
  assert.equal(row.sessionId, sessionId)
  assert.equal(historyRow(row).structured, undefined)
  assert.equal(row.messageCount, 2)
  assert.deepEqual(
    row.previewMessages.map((m) => m.text),
    ['ArchiveOpening 中文', 'ArchiveAnswer']
  )
  assert.equal((await call('aiVault.getFirstUserPrompt', args)).prompt, 'ArchiveOpening 中文')
  const { full } = await call('aiVault.prepareSessionHandoffPrompt', args)
  assert.ok(full.includes('ArchiveAnswer') && !full.includes('ArchiveSecret'))
  await assert.rejects(call('aiVault.prepareSessionResume', args), /read.only|unsupported/i)
  assert.equal((await call('aiVault.deleteSession', args)).outcome, 'refused')
  try {
    await call('aiVault.setSearchEnabled', { enabled: true })
    assert.equal((await search('ArchiveAnswer'))[0]?.sessionId, sessionId)
    assert.deepEqual(await search('ArchiveSecret'), [])
    assert.deepEqual(await readFile(filePath), source)
    assert.deepEqual(
      (await readdir(profile)).filter((s) => s.startsWith('agent-session-domain.db')),
      ['agent-session-domain.db']
    )
    const db = new DatabaseSync(filePath)
    try {
      db.prepare('INSERT INTO agent_session_store_meta VALUES(?,?)').run(
        `journal.forgotten-chat:${sessionId}`,
        '{}'
      )
      assert.equal((await call('aiVault.getFirstUserPrompt', args)).prompt, null)
      assert.deepEqual(await list(), [])
    } finally {
      db.close()
    }
    assert.deepEqual(await list(), [])
    assert.deepEqual(await search('ArchiveAnswer'), [])
    await rename(filePath, `${filePath}.bak`)
    assert.deepEqual(await list(), [])
  } finally {
    await call('aiVault.setSearchEnabled', { enabled: false })
    await call('aiVault.clearSearchIndex')
  }
  console.log(
    'PASS Node archive honors clear, hidden rows, epoch, text tail and forgetting without resuming, deleting or writing sidecars'
  )
}
