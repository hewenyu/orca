import { prepareCheckpoints } from './chat-checkpoints.mjs'
import { decodeAgentSessionAgentsResult } from '../shared/agent-session/agent-discovery/agent-session-registered-agents.ts'
import { isCommittedAgentSessionAttachmentPath } from '../shared/agent-session/agent-session-attachments.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { WorkerDockSnapshot } from '../shared/orchestration/dock/worker-dock.ts'
import { WorkerApprovalsFrame } from '../shared/orchestration/orchestration-crew.ts'
import { AiVaultChatForkSourceSchema } from '../shared/ai-vault/contracts/ai-vault-chat-fork-contract.ts'
import { isHold } from '../desktop/chat/wire.ts'
import { eventually, message, operation, startHost } from './chat-fixture.mjs'

export async function verifyWorkers(app) {
  const owner = await app.create('codex')
  const other = await app.create('codex')
  const worker = await app.create('claude')
  const client = await app.connect()
  function monitor(sessionId) {
    const party = `orca_session_id:${sessionId}`
    const frames = []
    const snapshots = []
    const errors = []
    const subscribe = (method, params, schema, items) =>
      client.subscribe(
        `orchestration.${method}`,
        {
          party,
          ...params
        },
        (event) => {
          const parsed = schema.safeParse(event)
          if (!parsed.success) {
            errors.push(parsed.error)
          } else {
            items.push(parsed.data)
          }
        },
        (error) => errors.push(error)
      )
    const stopDock = subscribe(
      'workerDockSubscribe',
      { currentOnly: true, includeRows: true },
      WorkerDockSnapshot,
      snapshots
    )
    const stopApprovals = subscribe('workerApprovalsSubscribe', {}, WorkerApprovalsFrame, frames)
    const check = () => {
      if (errors.length) {
        throw errors[0]
      }
    }
    return { party, frames, snapshots, check, stopDock, stopApprovals }
  }
  const a = monitor(owner.sessionId)
  const b = monitor(other.sessionId)
  try {
    for (const feed of [a, b]) {
      await eventually(() => {
        feed.check()
        return feed.frames.length >= 2 && feed.snapshots.length
      }, 'initial worker state')
      assert.deepEqual(feed.frames, [{ type: 'begin' }, { type: 'complete' }])
      assert.deepEqual(feed.snapshots[0].identities, [])
    }
    const { dispatchId } = await app.call('orchestration.dispatch', {
      sessionId: worker.sessionId,
      coordinatorAddress: a.party,
      taskId: 'review',
      slotId: 'reviewer'
    })
    const id = await worker.send('APPROVE')
    const approval = await eventually(() => {
      a.check()
      return a.frames.find((frame) => frame.type === 'approval')?.entry.approval
    }, 'worker approval')
    assert.equal(approval.worker.dispatchId, dispatchId)
    assert.deepEqual(approval.allowedActions, ['allow', 'deny'])
    assert.equal(a.snapshots.at(-1).rows[0].dispatchId, dispatchId)
    const result = await app.call('orchestration.approvalAnswer', {
      dispatch: dispatchId,
      prompt: approval.approvalId,
      decision: 'deny',
      reason: 'Not needed'
    })
    assert.equal(result.decision, 'deny')
    await worker.done(id)
    assert.match(await worker.latestReply(), /Not needed/)
    await eventually(
      () => a.frames.at(-1)?.type === 'complete' && a.frames.at(-2)?.type === 'begin',
      'approval removal'
    )
    b.check()
    assert.equal(
      b.frames.some((frame) => frame.type === 'approval'),
      false
    )
    assert.equal(
      b.snapshots.some((frame) => frame.identities.length !== 0),
      false
    )
    for (const feed of [a, b]) {
      await feed.stopDock()
      await feed.stopApprovals()
    }
    for (const chat of [owner, other, worker]) {
      await chat.stop()
    }
  } finally {
    client.close()
  }
  console.log('PASS worker subscriptions, approvals and isolation between chats')
}

export async function verifyForks(app, events) {
  const registry = decodeAgentSessionAgentsResult(await app.session('agents', {}))
  const entry = registry.find(({ agent }) => agent === 'codex')
  assert.equal(entry.capabilities.fork, 'checkpoint')
  assert.equal(entry.capabilities.rewind, true)
  const parent = await app.create('codex')
  const first = await parent.send('original')
  await parent.done(first)
  const thread = (await events('codex')).findLast(({ msg }) => msg?.method === 'turn/start').msg
    .params.threadId
  const throughItemId = (await parent.history()).items.find(
    (row) => row.body.role === 'assistant'
  ).itemId
  const fork = (chat, firstMessage) =>
    app.create('codex', {}, firstMessage, { sessionId: chat.sessionId, throughItemId })
  const child = await fork(parent)
  const clientMessageId = operation()
  const side = await fork(child, { clientMessageId, body: message('side') })
  await side.done(clientMessageId)
  for (const chat of [child, side]) {
    const page = await chat.history()
    const from = page.items.find((row) => row.body.presentation === 'forked-from')
    assert.equal(from.body.forkedFrom.sessionId, parent.sessionId)
    const source = await app.call('orchestration.partyLocation', {
      address: `orca_session_id:${from.body.forkedFrom.sessionId}`
    })
    assert.deepEqual(source.location, {
      kind: 'chat',
      sessionId: parent.sessionId,
      worktreeId: app.worktree.slice(3)
    })
  }
  const forks = (await events('codex')).filter(({ msg }) => msg?.method === 'thread/fork')
  assert.deepEqual(
    forks.slice(-2).map(({ msg }) => msg.params.threadId),
    [thread, thread]
  )
  assert.equal(await child.latestReply(), 'codex-echo:original')
  assert.equal(await parent.latestReply(), 'codex-echo:original')
  assert.equal(await side.latestReply(), 'codex-echo:side')
  const terminal = await app.call('aiVault.prepareSessionResume', {
    sourceChat: { sessionId: parent.sessionId, workspaceId: app.worktree.slice(3) },
    executionHostId: 'local',
    fork: true
  })
  const source = AiVaultChatForkSourceSchema.parse(terminal.cliForkSource)
  assert.equal(source.sessionId, thread)
  assert.equal(source.cwd, app.cwd)
  assert.equal(source.sourceAgent, 'codex')
  assert.equal(terminal.forkedSession, undefined)
  const stay = await parent.send('FAIL_REVERT')
  await parent.done(stay)
  const snapshot = await parent.history()
  const rejected = await parent.mutate('rewind', { itemId: stay, expectedEpoch: snapshot.epoch })
  assert.equal(rejected.ok, false)
  assert.deepEqual((await parent.history()).items, snapshot.items)
  const foreign = await parent.send('FOREIGN_REVERT')
  await parent.done(foreign)
  const refused = await parent.mutate('rewind', { itemId: foreign, expectedEpoch: snapshot.epoch })
  assert.equal(refused.ok, false)
  assert.equal((await parent.history()).epoch, snapshot.epoch)
  assert.equal(await parent.latestReply(), 'codex-echo:FOREIGN_REVERT')
  const dropped = await parent.send('undo')
  await parent.done(dropped)
  const stale = parent.request('stale')
  const before = (await parent.history()).epoch
  const ok = await parent.mutate('rewind', { itemId: dropped, expectedEpoch: before })
  assert.ok(ok.ok, JSON.stringify(ok.refusal))
  await eventually(() => parent.current().epoch !== before, 'rewound epoch')
  assert.equal((await parent.wait(dropped, 0)).status, 'fenced')
  assert.equal((await app.session('send', stale)).refusal.code, 'agent_session_checkpoint_stale')
  assert.equal(await parent.latestReply(), 'codex-echo:FOREIGN_REVERT')
  assert.equal(await side.latestReply(), 'codex-echo:side')
  for (const chat of [parent, child, side]) {
    await chat.stop()
  }
  console.log(
    'PASS fork from inherited replies, CLI copy, rejected/confirmed rewind and old fences'
  )
}

export async function verifyQueue(app) {
  const chat = await app.create('codex')
  const running = await chat.send('HOLD')
  const first = await chat.send('first')
  const second = await chat.send('second')
  const third = await chat.send('discard')
  const order = () => chat.current().queuedMessages?.map(({ id }) => id)
  await eventually(() => order()?.length === 3, 'queued message cards')
  const update = async (method, fields) => {
    const result = await chat.mutate(`queuedMessage${method}`, fields)
    assert.equal(result.ok, true, JSON.stringify(result.refusal))
    return result.value
  }
  await update('Move', { messageId: second, beforeMessageId: first })
  await update('Delete', { messageId: third })
  const removed = await chat.wait(third, 0)
  assert.equal(removed.status, 'unproven')
  assert.equal(removed.reason, 'removed')
  assert.equal(removed.outcome, undefined)
  assert.deepEqual(order(), [second, first])
  const hold = { messageId: second, editId: randomUUID() }
  const lease = await update('EditHold', { ...hold, action: 'acquire' })
  assert.ok(isHold(lease))
  assert.equal(lease.status, 'held')
  assert.equal(
    (await update('EditHold', { ...hold, action: 'renew', editId: 'other' })).status,
    'changed'
  )
  assert.equal(
    (await update('Update', { messageId: second, expectedBodyFingerprint: 'wrong', text: 'lost' }))
      .status,
    'changed'
  )
  await update('Update', {
    messageId: second,
    expectedBodyFingerprint: lease.fingerprint,
    patch: { text: 'edited' }
  })
  assert.ok((await chat.mutate('cancel')).ok)
  await chat.done(running, 'cancellation')
  assert.equal((await chat.wait(second, 25)).stage, 'queued')
  assert.ok((await chat.mutate('queuedMessagesResume')).ok)
  assert.equal((await chat.wait(second, 100)).stage, 'queued')
  await update('EditHold', { ...hold, action: 'release' })
  await chat.done(first)
  const users = (await chat.history()).items.filter(({ body }) => body.role === 'user')
  assert.deepEqual(
    users.map(({ body }) => body.blocks[0].text),
    ['HOLD', 'edited', 'first']
  )
  assert.deepEqual(order(), [])
  await chat.stop()
  console.log('PASS queue order, edit leases, stale edits, deletion, paused cancel and delivery')
}

export async function verifyRestart(app, host, events, verifyTerminal) {
  const verifyCheckpoints = await prepareCheckpoints(app, events)
  const chat = await app.create('codex')
  const sessionId = chat.sessionId
  const done = chat.request('saved')
  const initial = await app.session('send', done)
  await chat.done(done.envelope.clientOperationId)
  const thread = (await events('codex')).findLast(({ msg }) => msg?.method === 'turn/start').msg
    .params.threadId
  const attachment = (method, fields) => app.call(`agentSessionAttachment.${method}`, fields)
  const name = '资料 1.txt'
  const bytes = Buffer.from('hello, 中文 ✓\n'.repeat(32000))
  const { uploadId } = await attachment('uploadStart', {
    sessionId,
    name,
    byteLength: bytes.length
  })
  const append = (offset, chunk) =>
    attachment('uploadAppend', {
      uploadId,
      offset,
      contentBase64: chunk.toString('base64')
    })
  const limit = 384 * 1024
  await assert.rejects(append(1, bytes.subarray(0, 1)), /offset/i)
  assert.equal((await append(0, bytes.subarray(0, limit))).offset, limit)
  await assert.rejects(attachment('uploadCommit', { uploadId }), /incomplete/i)
  await append(limit, bytes.subarray(limit))
  const committed = await attachment('uploadCommit', { uploadId })
  assert.equal(committed.byteLength, bytes.length)
  assert.equal(committed.fileName, name)
  assert.ok(isCommittedAgentSessionAttachmentPath(committed.path))
  assert.ok((await readFile(committed.path)).equals(bytes))
  const path = committed.path
  await assert.rejects(attachment('read', { path, sessionId: randomUUID() }))
  const running = await chat.send('TRIGGER_USER_INPUT')
  await chat.pending()
  const queued = await chat.send('after restart', undefined, undefined, {
    optionsAgent: 'codex',
    options: { model: 'retained-model', effort: 'high' }
  })
  const old = chat.request('retired')
  await chat.stop()
  app.close()
  await host.stop()
  app = await startHost(host, true)
  try {
    await verifyTerminal(app)
    await verifyCheckpoints(app)
    const resumed = await app.observe(sessionId)
    assert.notEqual(resumed.current().fence, old.envelope.expectedRuntimeFence)
    assert.equal((await app.session('send', old)).refusal.code, 'agent_session_checkpoint_stale')
    assert.deepEqual(await app.session('send', done), initial)
    assert.equal((await resumed.wait(running)).status, 'unproven')
    assert.deepEqual((await resumed.read('currentRequests')).requests, [])
    assert.equal(resumed.current().queuePause.reason, 'restarted')
    assert.equal((await resumed.wait(queued, 25)).stage, 'queued')
    assert.equal((await resumed.mutate('queuedMessagesResume')).ok, true)
    await resumed.done(queued)
    assert.equal(await resumed.latestReply(), 'codex-echo:after restart')
    const replay = (await events('codex')).findLast(({ msg }) => msg?.method === 'thread/resume')
    assert.equal(replay.msg.params.threadId, thread)
    const sent = (await events('codex')).findLast(({ msg }) => msg?.method === 'turn/start').msg
      .params
    assert.equal(sent.model, 'retained-model')
    assert.equal(sent.effort, 'high')
    const users = (await resumed.history()).items.filter(({ body }) => body.role === 'user')
    assert.deepEqual(
      users.map(({ body }) => body.blocks[0].text),
      ['saved', 'TRIGGER_USER_INPUT', 'after restart']
    )
    const read = await attachment('read', { path })
    assert.ok(Buffer.from(read.content, 'base64').equals(bytes))
    const tail = await attachment('readTextChunk', {
      path,
      offset: limit,
      length: bytes.length - limit,
      expectedSnapshot: committed.sha256
    })
    assert.ok(Buffer.from(tail.contentBase64, 'base64').equals(bytes.subarray(limit)))
    assert.equal(tail.eof, true)
    await writeFile(path, Buffer.alloc(bytes.length, 'x'))
    await assert.rejects(attachment('read', { path }), /changed/)
    await resumed.stop()
  } finally {
    app.close()
  }
  console.log(
    'PASS restart, stale prompts and fences, persisted replay, resume, chunked uploads and file changes'
  )
}
