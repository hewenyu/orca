import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { clients } from './live-inference.mjs'
import { model, rejectRequest, withInstalledAgent } from './agent-test-server.mjs'
import { startReply } from './agent-test-replies.mjs'

const prompt = (tag) => `Reply OK to ${tag}. Do not use tools or read files.`

async function waitForRequest(chat, id, observed) {
  const end = Date.now() + 60000
  while (Date.now() < end) {
    const result = await chat.wait(id, 500)
    if (result.status === 'done') {
      return result
    }
    assert.equal(result.status, 'timed_out')
    if (observed?.()) {
      return
    }
    if (!result.blockedOn) {
      continue
    }
    const { itemId, revision, body } = await chat.pending()
    const questions = body.questions
    const choice = questions?.[0]?.options?.find((o) => o.label === model)
    if (body.kind !== 'question' || questions?.length !== 1 || !choice) {
      await chat.mutate('cancel')
      throw new Error('Unexpected input. No permission was granted.')
    }
    const answer = await chat.mutate('respondToQuestion', {
      itemId,
      expectedRevision: revision,
      answers: [{ questionId: questions[0].id, optionIds: [choice.id] }]
    })
    assert.ok(answer.ok)
  }
  throw new Error('Timed out waiting for the local error test')
}

async function check(agent) {
  const quoteTag = randomUUID()
  const firstTag = randomUUID()
  const secondTag = randomUUID()
  const reason = `Test rejection ${randomUUID()}`
  const held = new Set()
  let rejected = 0
  function respond(res, request) {
    const body = JSON.stringify(request)
    if (agent === 'antigravity' && body.includes(quoteTag)) {
      return startReply(agent, res, request, `\n⚠ ${reason}\n`)()
    }
    if (body.includes(secondTag)) {
      rejected++
      return rejectRequest(res, reason)
    }
    if (body.includes(firstTag)) {
      held.add(res)
      res.once('close', () => held.delete(res))
      return
    }
    rejectRequest(res, 'Unexpected local test request')
  }
  await withInstalledAgent(agent, respond, async (chat) => {
    const first = await chat.send(prompt(firstTag))
    await waitForRequest(chat, first, () => held.size > 0)
    assert.ok(held.size, 'The first turn must reach the test server')
    await delay(100)
    assert.ok((await chat.mutate('cancel')).ok)
    await chat.done(first, 'cancellation')
    for (const res of held) {
      rejectRequest(res, 'Cancelled request was released')
    }
    const second = await chat.send(prompt(secondTag))
    const result = await waitForRequest(chat, second)
    assert.ok(rejected > 0, 'Expected the new turn to receive HTTP 400')
    assert.equal(result.outcome, 'failure')
    assert.ok(JSON.stringify(result).includes(reason), 'Missing the rejection in the receipt')
    const { items } = await chat.history()
    assert.ok(JSON.stringify(items).includes(reason), 'Missing the rejection in history')
    assert.equal(items.filter((item) => item.body.role === 'user').length, 2)
    assert.equal((await chat.wait(first, 0)).outcome, 'cancellation')
    if (agent === 'antigravity') {
      assert.ok(!items.some((item) => item.body.role === 'assistant'))
      const quote = await chat.send(prompt(quoteTag))
      assert.equal((await waitForRequest(chat, quote)).outcome, 'success')
      assert.equal((await chat.latestReply()).trim(), `⚠ ${reason}`)
      assert.equal((await chat.wait(second, 0)).outcome, 'failure')
      console.log('PASS agy keeps identical warning text when the model really returned it')
    }
    await chat.stop()
    console.log(
      'PASS',
      agent,
      'cancel a pending request and reject the next one without changing the first receipt'
    )
  })
}

const requested = process.argv.slice(2)
for (const name of requested.length ? requested : clients) {
  await check(name === 'agy' ? 'antigravity' : name)
}
