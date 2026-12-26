import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { structuredAgentSessionCreateParams } from '../shared/agent-session/lifecycle/operations/structured-agent-session-create.ts'
import {
  MAX_PROMPT_BYTES,
  SendBody
} from '../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params.ts'
import { message, operation } from './chat-fixture.mjs'

export async function verifyMessageLimits(app) {
  const base = message('中文🎯\n"\\')
  const remaining = MAX_PROMPT_BYTES - Buffer.byteLength(JSON.stringify(base.blocks))
  const text = base.blocks[0].text + 'a'.repeat(remaining)
  const exact = message(text)
  const large = message(`${text}a`)
  assert.equal(SendBody.safeParse(exact).success, true)
  assert.equal(SendBody.safeParse(large).success, false)
  const sessionId = randomUUID()
  const create = structuredAgentSessionCreateParams({
    sessionId,
    agent: 'codex',
    worktree: app.worktree,
    tabId: randomUUID(),
    randomUuid: randomUUID,
    firstMessage: { clientMessageId: operation(), body: large }
  })
  const reject = (result) => {
    assert.equal(result.ok, false)
    assert.equal(result.refusal.code, 'agent_session_operation_invalid')
  }
  reject(await app.session('create', create))
  assert.ok(!(await app.call('agent.list')).agents.some((row) => row.sessionId === sessionId))
  const chat = await app.create('codex')
  const refuse = async (body) => {
    const clientMessageId = operation()
    const params = chat.request('', clientMessageId, 'queue-if-active', { body })
    reject(await app.session('send', params))
    assert.deepEqual(await chat.read('sendRecorded', { clientMessageId }), { recorded: false })
  }
  await refuse(large)
  await refuse({ ...base, blocks: Array.from({ length: 65 }, () => base.blocks[0]) })
  const pick = { name: 'test', path: '/example/SKILL.md' }
  for (const skills of [
    [],
    Array.from({ length: 17 }, () => ({ ...pick })),
    [{ name: 'missing' }],
    [{ ...pick, name: 'x'.repeat(513) }]
  ]) {
    await refuse({ ...base, skills })
  }
  const id = operation()
  assert.equal(
    (await app.session('send', chat.request('', id, 'queue-if-active', { body: exact }))).ok,
    true
  )
  await chat.done(id)
  await chat.send('HOLD')
  await refuse(large)
  const queued = await chat.send('keep this')
  const edit = await chat.mutate('queuedMessageUpdate', { messageId: queued, text: `${text}a` })
  reject(edit)
  assert.equal((await chat.wait(queued, 0)).stage, 'queued')
  await chat.send('finish', operation(), null)
  await chat.done(queued)
  assert.equal(await chat.latestReply(), 'codex-echo:keep this')
  await chat.stop()
  console.log(
    'PASS message bytes, segment and skill limits before create, send, queue and edit with the old draft intact'
  )
}
