import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chatWorkspace, startHost } from './chat-fixture.mjs'
import { temporaryRuntime } from './live-daemon.mjs'
import { clients, localInference } from './live-inference.mjs'

const model = 'sunshine-test'
const prompt = (tag) => `Reply OK to ${tag}. Do not use tools or read files.`

function replyAsModel(res, stream, text) {
  const base = { id: 'chatcmpl-test', created: Math.floor(Date.now() / 1000), model }
  const message = { role: 'assistant', content: text }
  if (!stream) {
    return res.end(
      JSON.stringify({
        ...base,
        object: 'chat.completion',
        choices: [{ index: 0, message, finish_reason: 'stop' }]
      })
    )
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const [delta, reason] of [
    [message, null],
    [{}, 'stop']
  ]) {
    const frame = {
      ...base,
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta, finish_reason: reason }]
    }
    res.write(`data: ${JSON.stringify(frame)}\n\n`)
  }
  res.end('data: [DONE]\n\n')
}

function testGateway() {
  const quote = randomUUID()
  const first = randomUUID()
  const second = randomUUID()
  const reason = `Test rejection ${randomUUID()}`
  const held = new Set()
  let rejected = 0
  function refuse(res, message) {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }))
  }
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://127.0.0.1').pathname
      res.setHeader('Content-Type', 'application/json')
      if (path === '/health') {
        return res.end('{}')
      }
      if (req.method === 'GET' && path.endsWith('/models')) {
        return res.end(
          JSON.stringify({
            object: 'list',
            data: [{ id: model, object: 'model', owned_by: 'local' }]
          })
        )
      }
      let body = ''
      for await (const chunk of req) {
        body += chunk.toString()
      }
      if (path.endsWith('/count_tokens')) {
        return res.end('{"input_tokens":32}')
      }
      if (req.method === 'POST' && /\/(responses|completions|messages)$/.test(path)) {
        if (path.endsWith('/chat/completions') && body.includes(quote)) {
          return replyAsModel(res, JSON.parse(body).stream, `\n⚠ ${reason}\n`)
        }
        if (body.includes(second)) {
          rejected++
          return refuse(res, reason)
        }
        if (body.includes(first)) {
          held.add(res)
          res.once('close', () => held.delete(res))
          return
        }
      }
      refuse(res, 'Unexpected local test request')
    } catch {
      res.destroy()
    }
  })
  return {
    server,
    quote,
    first,
    second,
    reason,
    held,
    rejected: () => rejected,
    release() {
      for (const res of held) {
        refuse(res, 'Cancelled request was released')
      }
    }
  }
}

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
  assert.ok(clients.includes(agent), 'Use claude, codex or agy')
  const gateway = testGateway()
  const { server } = gateway
  let host
  let app
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const inference = localInference(agent, {
      SUNSHINE_TEST_LLM_PORT: String(server.address().port),
      SUNSHINE_TEST_LLM_MODEL: model
    })
    host = await temporaryRuntime(false, inference.env)
    await inference.setup(host.home, chatWorkspace)
    app = await startHost(host)
    const paths = await app.call('cli.localAgentPaths')
    assert.equal(paths[agent]?.state, 'found', 'Install the agent CLI on PATH')
    const exe = await realpath(paths[agent].executablePath)
    assert.ok(
      !exe.startsWith(join(resolve(import.meta.dirname, '../tests'), 'harnesses/')),
      'Remove harnesses from PATH'
    )
    console.log('Testing', agent, exe, 'with a loopback HTTP test server')
    const chat = await app.create(agent)
    const first = await chat.send(prompt(gateway.first))
    await waitForRequest(chat, first, () => gateway.held.size > 0)
    assert.ok(gateway.held.size, 'The first turn must reach the test server')
    await delay(100)
    assert.ok((await chat.mutate('cancel')).ok)
    await chat.done(first, 'cancellation')
    gateway.release()
    const second = await chat.send(prompt(gateway.second))
    const result = await waitForRequest(chat, second)
    assert.ok(gateway.rejected() > 0, 'Expected the new turn to receive HTTP 400')
    assert.equal(result.outcome, 'failure')
    assert.ok(
      JSON.stringify(result).includes(gateway.reason),
      'Missing the rejection in the receipt'
    )
    const { items } = await chat.history()
    assert.ok(JSON.stringify(items).includes(gateway.reason), 'Missing the rejection in history')
    assert.equal(items.filter((item) => item.body.role === 'user').length, 2)
    assert.equal((await chat.wait(first, 0)).outcome, 'cancellation')
    if (agent === 'antigravity') {
      assert.ok(!items.some((item) => item.body.role === 'assistant'))
      const quote = await chat.send(prompt(gateway.quote))
      assert.equal((await waitForRequest(chat, quote)).outcome, 'success')
      assert.equal((await chat.latestReply()).trim(), `⚠ ${gateway.reason}`)
      assert.equal((await chat.wait(second, 0)).outcome, 'failure')
      console.log('PASS agy keeps identical warning text when the model really returned it')
    }
    await chat.stop()
    console.log(
      'PASS',
      agent,
      'cancel a pending request and reject the next one without changing the first receipt'
    )
  } finally {
    app?.close()
    server.closeAllConnections()
    server.close()
    await host?.cleanup()
  }
}
const requested = process.argv.slice(2)
for (const name of requested.length ? requested : clients) {
  await check(name === 'agy' ? 'antigravity' : name)
}
