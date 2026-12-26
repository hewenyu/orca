import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { startReply } from './agent-test-replies.mjs'
import { rejectRequest, withInstalledAgent } from './agent-test-server.mjs'
import { eventually, operation } from './chat-fixture.mjs'
import { clients } from './live-inference.mjs'

function controlReplies(agent, mode) {
  const tag = randomUUID()
  const prompt = (n) => `Reply briefly without calling tools. ${tag}-Q${n}`
  const calls = []
  let rejecting = false
  function respond(res, body) {
    const context = JSON.stringify(body.input ?? body.messages ?? [])
    const input = [1, 2, 3, 4].filter((n) => context.includes(`${tag}-Q${n}`))
    if (!input.length) {
      return rejectRequest(res, 'Unrelated request')
    }
    if (!body.tools?.length) {
      return startReply(agent, res, body, 'Title')()
    }
    const last = input.at(-1)
    if (last === 2 && rejecting) {
      return rejectRequest(res, 'Refused during follow-up')
    }
    const partial = mode === 'partial' && last === 1
    const finish = partial ? startReply(agent, res, body, 'BEGIN_REPLY ') : undefined
    function release() {
      if (res.destroyed || res.writableEnded) {
        return
      }
      if (mode === 'error' && last === 2) {
        rejecting = true
        return rejectRequest(res, 'Refused during follow-up')
      }
      if (finish) {
        return finish('END')
      }
      startReply(agent, res, body, `REPLY_${last}`)()
    }
    calls.push({ input, release })
    if (last === 4) {
      release()
    }
  }
  async function step(i, expected) {
    const call = await eventually(() => calls[i], `model request ${i + 1}`, 30000)
    assert.deepEqual(call.input, expected)
    return call
  }
  return { prompt, respond, step, calls }
}

async function sendNow(chat, text, sendRequest) {
  const request = chat.request(text, operation(), null)
  const sent = await sendRequest(request)
  assert.equal(sent.ok, true, JSON.stringify(sent.refusal))
  assert.deepEqual(await sendRequest(request), sent)
  return sent.value.clientMessageId
}

function messageIds(items) {
  return items.filter((r) => r.body.kind === 'message').map((r) => r.itemId)
}

async function checkCut(app, chat, history, first, second) {
  const reply = history.items.find((r) => r.body.role === 'assistant')
  const child = await app.create('antigravity', {}, undefined, {
    sessionId: chat.sessionId,
    throughItemId: reply.itemId
  })
  const expected = [first, reply.itemId]
  assert.deepEqual(messageIds((await child.history()).items), expected)
  await child.stop()
  const rewound = await chat.mutate('rewind', { itemId: second, expectedEpoch: history.epoch })
  assert.ok(rewound.ok, JSON.stringify(rewound.refusal))
  await eventually(() => chat.current().epoch !== history.epoch, 'rewind')
  assert.deepEqual(messageIds((await chat.history()).items), expected)
  assert.equal((await chat.wait(second, 0)).status, 'fenced')
}

async function check(agent, mode) {
  const agy = agent === 'antigravity'
  const { prompt, respond, step, calls } = controlReplies(agent, mode)
  await withInstalledAgent(agent, respond, async (chat, restart, sendRequest) => {
    const first = await chat.send(prompt(1))
    const initial = await step(0, [1])
    if (mode === 'partial') {
      await eventually(
        async () => (await chat.latestReply())?.includes('BEGIN_REPLY'),
        'visible stream'
      )
    }
    const next = await sendNow(chat, prompt(2), sendRequest)
    const keys = [first, next]
    if (mode === 'group') {
      keys.push(await sendNow(chat, prompt(3), sendRequest))
    }
    const queue =
      mode === 'early' || mode === 'group' || mode === 'restart' ? await chat.send(prompt(4)) : null
    if (queue) {
      assert.equal((await chat.wait(queue, 0)).stage, 'queued')
    }
    await delay(350)
    for (const key of keys) {
      assert.equal((await chat.wait(key, 0)).status, 'timed_out')
    }
    if (mode === 'restart') {
      const { resumed } = await restart()
      for (const key of keys) {
        assert.equal((await resumed.wait(key, 0)).status, 'unproven')
      }
      const sub = (await resumed.history()).submissions.find((s) => s.clientMessageId === next)
      assert.equal(sub.dispatchState, 'unknown')
      assert.equal(sub.answeredInTurn, undefined)
      assert.equal((await resumed.wait(queue, 0)).stage, 'queued')
      assert.equal(resumed.current().queuePause.reason, 'restarted')
      assert.equal(calls.length, 1)
      return
    }
    initial.release()
    let active = await step(1, mode === 'group' ? [1, 2, 3] : [1, 2])
    if (mode === 'chain') {
      keys.push(await sendNow(chat, prompt(3), sendRequest))
      await delay(250)
      active.release()
      active = await step(2, [1, 2, 3])
    }
    assert.equal(chat.current().working, true)
    assert.equal((await chat.wait(next, 0)).status, 'timed_out')
    if (queue) {
      assert.equal((await chat.wait(queue, 0)).stage, 'queued')
    }
    if (mode === 'cancel') {
      assert.ok((await chat.mutate('cancel')).ok)
    } else {
      active.release()
    }
    const outcome = mode === 'cancel' ? 'cancellation' : mode === 'error' ? 'failure' : 'success'
    const receipts = await Promise.all(keys.map((key) => chat.wait(key, 30000)))
    for (const [i, r] of receipts.entries()) {
      if (agy && mode === 'cancel' && i === 1) {
        assert.equal(r.status, 'unproven')
        assert.equal(r.reason, 'shared_unattributed')
        continue
      }
      assert.equal(r.status, 'done')
      assert.equal(r.outcome, outcome)
      const own = agy && mode !== 'cancel' && (i === 0 || mode !== 'group')
      assert.equal(r.turn, own ? 'own' : 'shared')
      const source = agy && mode !== 'cancel' && i > 0 ? 1 : 0
      assert.equal(r.turnItemId, receipts[source].turnItemId)
    }
    if (agy && mode !== 'cancel') {
      assert.notEqual(receipts[0].turnItemId, receipts[1].turnItemId)
    }
    const last = queue ?? (await chat.send(prompt(4)))
    const lastReceipt = await chat.wait(last, 30000)
    assert.equal(lastReceipt.outcome, 'success')
    assert.equal(lastReceipt.turn, 'own')
    assert.notEqual(lastReceipt.turnItemId, receipts.at(-1).turnItemId)
    assert.equal((await chat.latestReply()).trim(), 'REPLY_4')
    assert.equal(calls.length, mode === 'chain' ? 4 : 3)
    const history = await chat.history()
    const answers = history.items.filter((r) => r.body.role === 'assistant')
    assert.ok(answers.every((r) => r.body.state !== 'running'))
    assert.deepEqual(
      history.items.filter((r) => r.body.role === 'user').map((r) => r.itemId),
      [...keys, last]
    )
    if (outcome === 'success') {
      const matches = answers.filter(
        (r) =>
          r.body.blocks
            .map((b) => b.text)
            .join('')
            .trim() === `REPLY_${keys.length}`
      )
      assert.equal(matches.length, 1)
      assert.equal(matches[0].turnScope.turnItemId, receipts[1].turnItemId)
      if (agy) {
        assert.equal(
          answers[0].body.blocks[0].text.trim(),
          mode === 'partial' ? 'BEGIN_REPLY END' : 'REPLY_1'
        )
        const order = [
          first,
          answers[0].itemId,
          ...keys.slice(1),
          answers[1].itemId,
          last,
          answers[2].itemId
        ]
        assert.deepEqual(messageIds(history.items), order)
        await eventually(() => !chat.current().working, 'idle')
        assert.deepEqual(messageIds(chat.current().items), order)
      }
    }
    const { app, resumed } = await restart()
    for (const receipt of [...receipts, lastReceipt]) {
      const stored = await resumed.wait(receipt.requestId, 0)
      assert.equal(stored.status, receipt.status)
      assert.equal(stored.turn, receipt.turn)
      assert.equal(stored.turnItemId, receipt.turnItemId)
      assert.equal(stored.outcome, receipt.outcome)
    }
    assert.deepEqual((await resumed.history()).items, history.items)
    if (agy && mode === 'early') {
      await checkCut(app, resumed, history, first, next)
    }
  })
  console.log(
    'PASS installed',
    agent,
    'steering',
    mode,
    'inputs',
    JSON.stringify(calls.map((c) => c.input))
  )
}

const requested = process.argv.slice(2)
for (const name of requested.length ? requested : clients) {
  const agent = name === 'agy' ? 'antigravity' : name
  const modes = agent === 'antigravity' ? ['group', 'restart'] : ['chain', 'error']
  for (const mode of ['early', 'partial', ...modes, 'cancel']) {
    await check(agent, mode)
  }
}
