import assert from 'node:assert/strict'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  structuredAgentSessionSendBody,
  structuredAgentSessionMessageSendMutation
} from '../shared/agent-session/requests/structured-agent-session-send-mutation.ts'
import {
  agentSessionTranscriptRows,
  isAgentSessionContextClear
} from '../shared/agent-session/conversation-context/agent-session-context-clear.ts'
import { isAgentSessionConversationCommandResult } from '../shared/agent-session/conversation-context/agent-session-conversation-command.ts'
import { readAgentMessageSource } from '../shared/agent-session/journal/agent-session-message-source.ts'
import { orchestrationMailDisplayText } from '../shared/agent-session/view/messages/orchestration-mail-display-text.ts'
import { formatNativeChatFileReference } from '../shared/native-chat/input/composer/agent-image-paste.ts'
import { eventually, operation } from './chat-fixture.mjs'

export async function verifyContext(app, events) {
  const chat = await app.create('codex')
  const original = await chat.send('some earlier context')
  await chat.done(original)
  const previous = chat.request('stale')
  const previousTurn = chat.current().latestTurn.turn.turnId
  const command = (command, fields = {}, id = operation()) =>
    chat.mutate('conversationCommand', { command, ...fields }, id)
  const compactId = operation()
  const compact = await command('compact', {}, compactId)
  assert.ok(isAgentSessionConversationCommandResult(compact.value))
  await chat.done(compactId)
  const threadId = (await events('codex')).findLast((e) => e.msg?.method === 'turn/start').msg
    .params.threadId
  const compactions = async () =>
    (await events('codex')).filter(
      (e) => e.msg?.method === 'thread/compact/start' && e.msg.params.threadId === threadId
    ).length
  assert.equal(await compactions(), 1)
  assert.equal((await command('compact', { instructions: 'unsupported' })).ok, false)
  const running = await chat.send('HOLD')
  assert.equal((await command('clear')).ok, false)
  const queued = operation()
  const deferred = await command('compact', { delivery: 'queue-if-active' }, queued)
  assert.equal(deferred.value.queued.messageId, queued)
  await chat.done(await chat.send('finish', operation(), null))
  await chat.done(running)
  await chat.done(queued)
  assert.equal(await compactions(), 2)
  const op = operation()
  const before = chat.current().fence
  const cleared = await command('clear', {}, op)
  assert.ok(isAgentSessionConversationCommandResult(cleared.value))
  await eventually(() => chat.current().fence !== before, 'changed fence')
  assert.deepEqual(
    (await app.session('send', previous)).refusal.code,
    'agent_session_checkpoint_stale'
  )
  assert.equal((await chat.wait(original, 0)).status, 'fenced')
  assert.equal((await chat.mutate('rewind', { turnId: previousTurn })).ok, false)
  assert.equal(chat.current().latestTurn, null)
  assert.deepEqual((await app.call('agent.read', { id: chat.sessionId })).entries, [])
  assert.ok((await chat.history()).items.some((row) => row.itemId === original))
  const fresh = await chat.send('new context')
  await chat.done(fresh)
  assert.deepEqual(await command('clear', {}, op), cleared)
  const rows = agentSessionTranscriptRows((await chat.history()).items)
  assert.ok(isAgentSessionContextClear(rows[0].body))
  assert.equal(rows[1].itemId, fresh)
  const starts = (await events('codex')).filter((e) => e.msg?.method === 'turn/start')
  assert.notEqual(starts.at(-1).msg.params.threadId, starts.at(-2).msg.params.threadId)
  await chat.stop()
  const claude = await app.create('claude')
  const id = operation()
  const value = await claude.mutate(
    'conversationCommand',
    { command: 'compact', instructions: 'preserve file list' },
    id
  )
  assert.ok(value.ok)
  await claude.done(id)
  assert.equal(await claude.latestReply(), 'claude-echo:/compact preserve file list')
  await claude.stop()

  const locked = await app.create('claude', { model: 'signed-out' })
  const logged = (await events('claude')).length
  const refused = await locked.send('retain draft')
  assert.equal((await locked.wait(refused)).status, 'refused')
  const attempts = (await events('claude')).slice(logged)
  assert.equal(attempts.filter((entry) => entry.event === 'launch').length, 2)
  assert.ok(!attempts.some((entry) => entry.msg?.type === 'user'))
  const page = await locked.history()
  assert.equal(page.items.length, 1)
  assert.equal(page.items[0].body.failure.kind, 'notSignedIn')
  assert.equal(page.queuedMessages.length, 1)
  const [card] = page.queuedMessages
  assert.equal(card.state, 'returned')
  assert.equal(card.body.blocks[0].text, 'retain draft')
  assert.ok((await locked.mutate('setOption', { key: 'model', value: 'default' })).ok)
  assert.ok((await locked.mutate('queuedMessagesResume')).ok)
  await locked.done(card.messageId)
  assert.equal(await locked.latestReply(), 'claude-echo:retain draft')
  await locked.stop()
  console.log('PASS one safe sign-in recheck, retained draft and explicit resend')
  console.log(
    'PASS clear preserves the archive, changes the thread, rejects stale requests and compacts through provider commands'
  )
}

export async function verifyImages(app, events) {
  const png = await readFile(join(import.meta.dirname, '../brand/favicon.png'))
  const data = png.toString('base64')
  await writeFile(join(app.cwd, 'README.md'), 'fixture')
  await writeFile(join(app.cwd, 'logo.png'), png)
  const search = await app.call('files.searchPaths', {
    worktree: app.worktree,
    query: 'REA',
    mode: 'quick-open',
    limit: 30
  })
  assert.equal(search.files[0].relativePath, 'README.md')
  assert.equal(search.totalCount, 1)
  const files = await app.call('files.listAll', {
    worktree: app.worktree,
    excludePaths: ['README.md'],
    maxResults: 2
  })
  assert.deepEqual(files, ['logo.png'])
  const marker = join(app.cwd, '.agy-text-only')
  for (const mode of ['codex', 'claude', 'antigravity', 'text-only']) {
    const textOnly = mode === 'text-only'
    const agent = textOnly ? 'antigravity' : mode
    if (textOnly) {
      await writeFile(marker, '')
    }
    const chat = await app.create(agent)
    assert.equal((await chat.read('options')).acceptsImages, true)
    const { sessionId } = chat
    const upload = (method, fields) => app.call(`agentSessionAttachment.${method}`, fields)
    const { uploadId } = await upload('uploadStart', {
      sessionId,
      name: 'logo @ 1.png',
      byteLength: png.length
    })
    await upload('uploadAppend', { uploadId, offset: 0, contentBase64: data })
    const { path } = await upload('uploadCommit', { uploadId })
    const id = operation()
    const mutation = structuredAgentSessionMessageSendMutation({
      sessionId,
      clientOperationId: id,
      expectedRuntimeFence: chat.current().fence,
      body: structuredAgentSessionSendBody('image test', [{ path }])
    })
    const received = await app.session('send', mutation)
    assert.ok(received.ok, JSON.stringify(received.refusal))
    await chat.done(id)
    const stored = (await chat.history()).items.find((row) => row.itemId === id)
    assert.equal(stored.body.blocks.at(-1).path, path)
    if (agent === 'claude') {
      const msg = (await events('claude')).findLast((row) => row.msg?.type === 'user').msg
      const img = msg.message.content.find((block) => block.type === 'image')
      assert.deepEqual(img.source, { type: 'base64', media_type: 'image/png', data })
    } else if (agent === 'antigravity') {
      const msg = (await events('agy')).findLast((row) => row.msg?.method === 'session/prompt').msg
      assert.equal((await chat.read('options')).acceptsImages, !textOnly)
      assert.deepEqual(msg.params.prompt, [
        { type: 'text', text: 'image test' },
        textOnly
          ? { type: 'text', text: formatNativeChatFileReference(path) }
          : { type: 'image', mimeType: 'image/png', data }
      ])
      if (textOnly) {
        await unlink(marker)
      }
    } else {
      const msg = (await events('codex')).findLast((row) => row.msg?.method === 'turn/start').msg
      assert.deepEqual(
        msg.params.input.map((block) => block.type),
        ['text', 'localImage']
      )
      const img = msg.params.input.find((block) => block.type === 'localImage')
      assert.equal(img.path, path)
      assert.equal((await readFile(img.path)).equals(png), true)
    }
    await chat.stop()
  }
  console.log(
    'PASS @mentions and PNG delivery as a local path or original base64 to all three providers'
  )
}

export async function verifyMail(app) {
  const first = await app.create('codex')
  const second = await app.create('claude')
  const sender = `orca_session_id:${first.sessionId}`
  const receiver = `orca_session_id:${second.sessionId}`
  const send = (fields) => app.call('orchestration.send', fields)
  const reply = (fields) => app.call('orchestration.reply', fields)
  const subject = '编译 🔍 result'
  const body = 'The message contains a UTF-16 surrogate pair 🐳.'
  const fields = { from: sender, to: receiver, subject, body, requestId: operation() }
  const receipt = await send(fields)
  assert.equal(receipt.deliveredToChat, true)
  assert.deepEqual(await send(fields), receipt)
  async function check(chat, original, senderId, displayed) {
    const rows = (await chat.history()).items.filter((row) => row.body.role === 'user')
    assert.equal(rows.length, 1)
    const row = rows[0]
    const source = readAgentMessageSource(row.body.from)
    assert.equal(source.kind, 'agent')
    assert.equal(source.senders[0].party.orcaSessionId, senderId)
    assert.equal(source.senders[0].party.terminalHandle, null)
    const mail = source.orchestration.messages[0]
    assert.equal(mail.messageId, original.messageId)
    assert.equal(orchestrationMailDisplayText(row.body.blocks[0].text, mail, false), displayed)
    await chat.done(row.itemId)
  }
  await check(second, receipt, first.sessionId, `${subject}\n\n${body}`)
  await assert.rejects(
    reply({ id: receipt.messageId, from: sender, body: 'mismatched' }),
    /recipient/i
  )
  const answer = await reply({
    id: receipt.messageId,
    from: receiver,
    body: '已收到',
    subject: 'ack'
  })
  assert.equal(answer.to, sender)
  assert.equal(answer.deliveredToChat, true)
  await check(first, answer, second.sessionId, 'ack\n\n已收到')
  await first.stop()
  await second.stop()
  console.log('PASS attributed mail, UTF-16 display text and a single reply to the original chat')
}
