import assert from 'node:assert/strict'
import { chatPaneKey } from '../shared/agent-session/view/chat-pane-address.ts'
import { latestLiveAgentStatusRowsByPaneKey } from '../shared/agent-status/live-agent-status-rows.ts'
import { eventually, operation } from './chat-fixture.mjs'

async function ask(chat, text, kind) {
  const id = await chat.send(text)
  const item = await chat.pending()
  assert.equal(item.body.kind, kind)
  const wait = await chat.wait(id, 0)
  assert.equal(wait.status, 'timed_out')
  assert.equal(wait.blockedOn, kind === 'question' ? 'question' : 'permission')
  const answer = async (fields, revision = item.revision, op) =>
    chat.mutate(
      kind === 'question' ? 'respondToQuestion' : 'respondToApproval',
      { itemId: item.itemId, expectedRevision: revision, ...fields },
      op
    )
  const resolve = async (fields) => {
    const op = operation()
    assert.equal(
      (await answer(fields, item.revision + 1)).refusal.code,
      'agent_session_item_revision_stale'
    )
    const first = await answer(fields, item.revision, op)
    assert.equal(first.ok, true, JSON.stringify(first.refusal))
    assert.deepEqual(await answer(fields, item.revision, op), first)
    assert.equal((await answer(fields)).refusal.code, 'agent_session_already_resolved')
    await chat.done(id)
    assert.equal((await chat.read('currentRequests')).requests.length, 0)
    return chat.latestReply()
  }
  return { item, answer, resolve }
}

export async function verifyQuestions(app) {
  const codex = await app.create('codex')
  const batch = await ask(codex, 'TRIGGER_USER_INPUT', 'question')
  const answers = batch.item.body.questions.map(({ id }, i) => ({
    questionId: id,
    optionIds: [],
    other: `value-${i}`
  }))
  assert.equal((await batch.answer({ answers: answers.slice(1) })).ok, false)
  const batched = await batch.resolve({ answers })
  assert.deepEqual(JSON.parse(batched.slice('batched:'.length)), {
    q1: { answers: ['value-0'] },
    q2: { answers: ['value-1'] }
  })
  const approval = await ask(codex, 'APPROVE', 'approval')
  assert.ok(!approval.item.body.options.some(({ id }) => id === 'acceptForSession'))
  assert.equal((await approval.answer({ selectedOptionId: 'acceptForSession' })).ok, false)
  assert.equal(await approval.resolve({ selectedOptionId: 'decline' }), 'approved:decline')
  await codex.stop()

  const claude = await app.create('claude')
  const grouped = await ask(claude, 'TRIGGER_ASK', 'question')
  const [color, size] = grouped.item.body.questions
  const answer = await grouped.resolve({
    answers: [
      { questionId: size.id, optionIds: [size.options[0].id, size.options[2].id] },
      { questionId: color.id, optionIds: [color.options[0].id] }
    ]
  })
  const decision = (reply) => JSON.parse(reply.slice('decision:'.length))
  assert.deepEqual(decision(answer).updatedInput.answers, {
    'Which color?': 'Blue — Ocean',
    'Which sizes?': ['S', 'L']
  })
  const plan = await ask(claude, 'TRIGGER_EXIT_PLAN', 'approval')
  const denied = decision(await plan.resolve({ selectedOptionId: 'deny', feedback: 'Check files' }))
  assert.equal(denied.behavior, 'deny')
  assert.match(denied.message, /Check files/)
  const perm = await ask(claude, 'APPROVE', 'approval')
  const grant = decision(await perm.resolve({ selectedOptionId: 'allowForSession' }))
  assert.equal(grant.updatedPermissions[0].destination, 'session')
  assert.equal(grant.updatedInput.content, 'hello')
  const cancelled = await ask(claude, 'APPROVE', 'approval')
  assert.equal(decision(await cancelled.resolve({ cancelled: true })).behavior, 'deny')
  for (const text of ['/clear', '/new', '/reset']) {
    const request = claude.request(text)
    assert.equal((await app.session('send', request)).ok, false)
    assert.equal(
      (await claude.read('sendRecorded', { clientMessageId: request.envelope.clientOperationId }))
        .recorded,
      false
    )
  }
  await claude.stop()

  const agy = await app.create('antigravity')
  const form = await ask(agy, 'FORM', 'question')
  const submitted = await form.resolve({
    answers: form.item.body.questions.map((question) => ({
      questionId: question.id,
      optionIds: [question.options[0].id]
    }))
  })
  assert.deepEqual(JSON.parse(submitted.slice('form:'.length)), {
    action: 'accept',
    content: { q1: '1', q2: true }
  })
  const permission = await ask(agy, 'TRIGGER_INTERACTION', 'question')
  assert.equal(await permission.resolve({ selectedOptionId: 'opt_yes' }), 'answered:opt_yes')
  await agy.stop()
  console.log(
    'PASS grouped questions, permission scope, plan feedback, cancellation, ACP elicitation and stale revisions'
  )
}

export async function verifyClaudeSteering(app) {
  const chat = await app.create('claude')
  const starting = await chat.send('TOOL_WAIT')
  await eventually(
    async () => (await chat.history()).items.some((item) => item.body.kind === 'tool-call'),
    'Claude tool in progress'
  )
  const correction = await chat.send('STEER_CUT', operation(), null)
  const reply = await chat.done(correction)
  const opener = await chat.done(starting)
  assert.equal(reply.turnItemId, opener.turnItemId)
  assert.equal(reply.turn, 'shared')
  assert.equal(opener.turn, 'shared')
  assert.equal(await chat.latestReply(), 'Kept the correction')
  const rows = (await chat.history()).items
  assert.equal(rows.filter((item) => item.body.role === 'user').length, 2)
  assert.equal(rows.find((item) => item.body.kind === 'tool-call').body.state, 'failed')
  const next = await chat.send('HOLD')
  const canceled = await chat.send('STEER_IDLE', operation(), null)
  await chat.done(next, 'cancellation')
  await chat.done(canceled, 'cancellation')
  assert.equal((await chat.done(await chat.send('next question'))).turn, 'own')
  assert.equal(await chat.latestReply(), 'claude-echo:next question')
  await chat.stop()
  console.log(
    'PASS Claude keeps a steered turn open through tool interruption and child results, idle ends a held Stop'
  )
}

async function verifyAgyMessages(chat) {
  const replies = []
  for (const shown of [false, true]) {
    await chat.read('liveTextShown', { shown })
    const id = await chat.send('MESSAGE_IDS')
    await chat.done(id)
    const { items } = await chat.history()
    const rows = items
      .slice(items.findIndex((row) => row.itemId === id) + 1)
      .filter((row) => row.body.role === 'assistant')
    assert.deepEqual(
      rows.map((row) => row.body.blocks[0].text),
      [
        'Interrupted fragment',
        'New attempt',
        '\n⚠ request failed (code 400): quoted example\n',
        'Final answer'
      ]
    )
    assert.ok(rows.every((row) => row.body.state === 'completed'))
    replies.push(...rows.map((row) => row.itemId))
    assert.equal(await chat.latestReply(), 'Final answer')
  }
  assert.equal(new Set(replies).size, 8)
  console.log(
    'PASS agy message identities across interleaved chunks, tools, a quoted warning and reused IDs'
  )
}

export async function verifyAgySteering(app) {
  const chat = await app.create('antigravity')
  assert.equal((await chat.read('options')).steering, 'inject')
  const steer = (text) => chat.send(text, operation(), null)
  const first = await chat.send('STEER_START')
  await eventually(async () => (await chat.latestReply()) === 'First reply', 'streaming reply')
  const refused = await steer('STEER_REFUSED')
  const rejection = await chat.wait(refused)
  assert.equal(rejection.status, 'refused')
  assert.equal(rejection.reason, 'rejected_before_turn')
  assert.equal(rejection.outcome, undefined)
  const next = await steer('STEER_WAIT')
  assert.equal((await chat.wait(next, 0)).stage, 'submitted')
  const queued = await chat.send('after group')
  assert.equal((await chat.wait(first, 100)).status, 'timed_out')
  assert.equal((await chat.wait(queued, 0)).stage, 'queued')
  const last = await steer('STEER_LAST')
  await chat.done(queued)
  const receipts = await Promise.all([first, next, last, queued].map((id) => chat.wait(id, 0)))
  assert.ok(receipts.every((r) => r.outcome === 'success'))
  assert.deepEqual(
    receipts.map((r) => r.turn),
    ['own', 'shared', 'shared', 'own']
  )
  assert.equal(receipts[1].turnItemId, receipts[2].turnItemId)
  const replies = (await chat.history()).items.filter((item) => item.body.role === 'assistant')
  assert.deepEqual(
    replies.map((item) => item.body.blocks[0].text),
    ['First reply in full', 'Next reply', 'echo:after group']
  )
  assert.deepEqual(
    replies.map((item) => item.turnScope.turnItemId),
    [receipts[0].turnItemId, receipts[1].turnItemId, receipts[3].turnItemId]
  )
  const pending = await chat.send('HOLD')
  const follow = await steer('STEER_WAIT')
  assert.ok((await chat.mutate('cancel')).ok)
  assert.equal((await chat.done(pending, 'cancellation')).turn, 'shared')
  const unread = await chat.wait(follow)
  assert.equal(unread.status, 'unproven')
  assert.equal(unread.reason, 'shared_unattributed')
  assert.equal(unread.outcome, undefined)
  const tool = await chat.send('TOOL_WAIT')
  await eventually(
    async () => (await chat.history()).items.some((r) => r.body.kind === 'tool-call'),
    'tool in progress'
  )
  const after = await steer('STEER_AFTER_TOOL')
  const lastReply = await chat.done(after)
  const before = await chat.done(tool)
  assert.notEqual(lastReply.turnItemId, before.turnItemId)
  const call = (await chat.history()).items.find((r) => r.body.kind === 'tool-call')
  assert.equal(call.turnScope.turnItemId, before.turnItemId)
  assert.equal(call.body.state, 'failed')
  assert.equal(call.body.endedAs, 'unverifiable')
  await chat.stop()
  console.log(
    'PASS agy preserves the first reply, groups immediate instructions and holds the queue through Stop or completion'
  )
}

async function verifyRetry(app, agent, chat) {
  const before = Date.now()
  const id = await chat.send('RETRY_WAIT')
  const run = await eventually(() => chat.current().activity, 'retry activity')
  const other = await app.observe(chat.sessionId)
  assert.deepEqual(other.current().activity, run)
  assert.equal(run.turnId, chat.current().latestTurn.turn.turnId)
  assert.equal(run.retry.attempt, 2)
  assert.equal(run.retry.maxAttempts, 10)
  if (agent === 'claude') {
    assert.equal(run.retry.kind, 'rate_limited')
    assert.ok(run.retry.retryAt >= before + 12000 && run.retry.retryAt <= Date.now() + 12000)
  } else {
    assert.equal(run.retry.kind, 'connection_error')
    assert.equal(run.retry.retryAt, undefined)
  }
  assert.ok((await chat.mutate('cancel')).ok)
  await chat.done(id, 'cancellation')
  await eventually(() => !other.current().working, 'second window cancellation')
  assert.equal(chat.current().activity, null)
  assert.equal(other.current().activity, null)
  assert.ok(!JSON.stringify((await chat.history()).items).includes('retrying'))
  await other.stop()
  console.log('PASS', agent, 'turn-scoped retry in two windows, cleared on cancellation')
}

export async function verifyFailure(app) {
  for (const agent of ['codex', 'claude', 'antigravity']) {
    const chat = await app.create(agent)
    await chat.done(await chat.send('TRIGGER_ERROR'), 'failure')
    if (agent !== 'antigravity') {
      await verifyRetry(app, agent, chat)
    }
    const id = await chat.send(agent === 'codex' ? 'LATE_START' : 'HOLD')
    const [waiting, cancel] = await Promise.all([chat.wait(id, 5000), chat.mutate('cancel')])
    assert.ok(cancel.ok, JSON.stringify(cancel.refusal))
    assert.equal(waiting.status, 'done')
    assert.equal(waiting.outcome, 'cancellation')
    await chat.done(id, 'cancellation')
    await chat.done(await chat.send('recovered'))
    assert.match(await chat.latestReply(), /echo:recovered$/)
    if (agent === 'antigravity') {
      const refusal = await chat.done(await chat.send('ERROR_NOTICE'), 'failure')
      assert.match(JSON.stringify(refusal), /sample error/)
      await chat.done(await chat.send('QUOTED_NOTICE'))
      assert.match(await chat.latestReply(), /sample error\nQuoted error example/)
      await verifyAgyMessages(chat)
    }
    if (agent === 'codex') {
      const previous = chat.current().latestTurn.turn.turnId
      await chat.done(await chat.send('EARLY_REPLY'))
      assert.notEqual(chat.current().latestTurn.turn.turnId, previous)
      assert.equal(await chat.latestReply(), 'early reply')
      const starting = await chat.send('LATE_START')
      const early = await chat.send('early instruction', operation(), null)
      assert.equal((await chat.done(early)).turn, 'shared')
      assert.equal((await chat.done(starting)).turn, 'shared')
      assert.equal(await chat.latestReply(), 'steered:early instruction')
      await chat.done(await chat.send('STDERR'))
      await chat.done(await chat.send('FAIL'), 'failure')
      await chat.done(await chat.send('TRIGGER_EOF'), 'failure')
      await chat.done(await chat.send('resumed'))
      assert.match(await chat.latestReply(), /echo:resumed$/)
    }
    await chat.stop()
  }
  console.log('PASS failure propagation, early cancel, stderr backpressure, EOF and recovery')
}

export async function verifyModes(app, events) {
  const last = async (provider, method) =>
    (await events(provider)).findLast((event) => event.msg?.method === method)?.msg.params
  const codex = await app.create('codex', { permissionMode: 'auto', interactionMode: 'plan' })
  await codex.done(await codex.send('plan'))
  assert.equal((await last('codex', 'thread/start')).sandbox, 'workspace-write')
  const planned = await last('codex', 'turn/start')
  assert.equal(planned.collaborationMode.mode, 'plan')
  const set = (key, value) => codex.mutate('setOption', { key, value })
  assert.equal((await set('interactionMode', 'default')).ok, true)
  assert.equal((await codex.read('options')).current.permissionMode, 'auto')
  assert.equal((await set('permissionMode', 'ask')).ok, true)
  assert.equal((await set('unknown', 'plan')).ok, false)
  const hold = await codex.send('HOLD')
  await eventually(
    async () => (await last('codex', 'turn/start')).collaborationMode.mode === 'default',
    'Codex default mode'
  )
  const resume = await last('codex', 'thread/resume')
  assert.equal(resume.threadId, planned.threadId)
  assert.equal(resume.sandbox, 'read-only')
  assert.equal((await set('permissionMode', 'full-access')).ok, false)
  assert.equal((await codex.read('options')).current.permissionMode, 'ask')
  assert.equal((await codex.mutate('cancel')).ok, true)
  await codex.done(hold, 'cancellation')
  await codex.stop()

  const claude = await app.create('claude', {
    permissionMode: 'accept-edits',
    interactionMode: 'plan'
  })
  const plan = await ask(claude, 'TRIGGER_EXIT_PLAN', 'approval')
  const { args } = (await events('claude')).findLast(({ event }) => event === 'launch')
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'plan')
  await plan.resolve({ selectedOptionId: 'allow' })
  await eventually(
    async () => (await claude.read('options')).current.interactionMode === 'default',
    'Claude plan approval'
  )
  const request = (await events('claude')).findLast(
    ({ msg }) => msg?.request?.subtype === 'set_permission_mode'
  )
  assert.equal(request.msg.request.mode, 'acceptEdits')
  assert.equal((await claude.read('options')).current.permissionMode, 'accept-edits')
  await claude.stop()

  const agy = await app.create('antigravity', { permissionMode: 'auto' })
  await agy.done(await agy.send('auto'))
  assert.equal((await last('agy', 'session/set_mode')).modeId, 'auto')
  await agy.stop()
  console.log(
    'PASS permission and interaction modes reach the CLI, survive resumption and reject changes while busy'
  )
}

export async function verifyMessageOptions(app, events) {
  const defaults = { model: 'saved-model', effort: 'low' }
  const override = { model: 'other-model', effort: 'high' }
  const check = async (provider, expected) => {
    const log = await events(provider)
    const last = (method) => log.findLast((e) => e.msg?.method === method)?.msg.params
    if (provider === 'codex') {
      const sent = last('turn/start')
      assert.equal(sent.model, expected.model)
      assert.equal(sent.effort, expected.effort)
      assert.equal(sent.collaborationMode.settings.reasoning_effort, expected.effort)
    } else if (provider === 'claude') {
      const { args } = log.findLast((e) => e.event === 'launch')
      assert.equal(args[args.indexOf('--model') + 1], expected.model)
      assert.equal(args[args.indexOf('--effort') + 1], expected.effort)
    } else {
      assert.equal(last('session/set_model').modelId, expected.model)
      assert.equal(last('session/set_config_option').value, expected.effort)
    }
  }
  for (const provider of ['codex', 'claude', 'agy']) {
    const agent = provider === 'agy' ? 'antigravity' : provider
    const chat = await app.create(agent, defaults)
    const withOptions = (text, control) => chat.send(text, undefined, undefined, control)
    await chat.done(await withOptions('one-off', { optionsAgent: agent, options: override }))
    await check(provider, override)
    assert.equal((await chat.read('options')).current.model, defaults.model)
    await chat.done(await chat.send('normal'))
    await check(provider, defaults)
    const rejected = chat.request('wrong mode', undefined, undefined, {
      targetSelection: { agent, permissionMode: 'full-access' }
    })
    assert.equal((await app.session('send', rejected)).ok, false)
    assert.equal((await chat.read('options')).current.permissionMode, 'ask')
    if (agent === 'codex') {
      const hold = await chat.send('HOLD')
      const messageId = await withOptions('second', { selection: override })
      const steer = await chat.mutate('queuedMessageSend', { messageId })
      assert.equal(steer.refusal?.code, 'agent_session_operation_invalid')
      assert.equal((await chat.wait(messageId, 0)).stage, 'queued')
      const entry = chat.current().queuedMessages.find((card) => card.id === messageId)
      assert.equal('executionOptions' in entry, false)
      assert.ok((await chat.mutate('queuedMessageUpdate', { messageId, text: 'changed' })).ok)
      assert.ok((await chat.mutate('cancel')).ok)
      await chat.done(hold, 'cancellation')
      assert.ok((await chat.mutate('queuedMessagesResume')).ok)
      await chat.done(messageId)
      assert.equal(await chat.latestReply(), 'codex-echo:changed')
      await check(provider, override)
    }
    await chat.stop()
  }
  console.log(
    'PASS per-message models and effort, restored defaults, queued edits and incompatible steering'
  )
}

export async function verifyActivity(app) {
  const client = await app.connect()
  let live = new Map()
  let error
  const stop = client.subscribe(
    'agentStatus.subscribe',
    {},
    (event) => {
      live = latestLiveAgentStatusRowsByPaneKey(event.rows)
    },
    (cause) => {
      error = cause
    }
  )
  try {
    for (const agent of ['codex', 'claude', 'antigravity']) {
      const chat = await app.create(agent)
      const key = chatPaneKey(chat.sessionId)
      async function check(expected) {
        await eventually(() => {
          if (error) {
            throw error
          }
          return live.get(key)?.state === expected
        }, 'workspace activity state')
        const rows = await app.call('agentStatus.getSnapshot')
        const row = latestLiveAgentStatusRowsByPaneKey(rows).get(key)
        assert.deepEqual(row, live.get(key))
        if (!expected) {
          return
        }
        assert.equal(row.state, expected)
        assert.equal(row.agentType, agent)
        assert.equal(row.worktreeId, app.worktree.slice(3))
        assert.equal(row.tabId, chat.params.tabId)
        assert.ok(row.receivedAt >= row.stateStartedAt)
        assert.equal(await app.call('agentStatus.getAuthority', { paneKey: key }), null)
      }
      const running = await chat.send('HOLD')
      await check('working')
      assert.ok((await chat.mutate('cancel')).ok)
      await chat.done(running, 'cancellation')
      if (agent === 'codex') {
        const question = await ask(chat, 'TRIGGER_USER_INPUT', 'question')
        await check('waiting')
        await question.resolve({
          answers: question.item.body.questions.map(({ id }) => ({
            questionId: id,
            optionIds: [],
            other: 'next'
          }))
        })
        const approval = await ask(chat, 'APPROVE', 'approval')
        await check('blocked')
        await approval.resolve({ selectedOptionId: 'decline' })
      }
      await chat.done(await chat.send('done'))
      await check('done')
      await chat.stop()
      assert.ok((await chat.mutate('delete', {})).ok)
      await check(undefined)
    }
  } finally {
    await stop()
    client.close()
  }
  console.log(
    'PASS workspace activity for running, questions, approvals, completed and deleted chats'
  )
}
