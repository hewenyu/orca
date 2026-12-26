import { decodeAgentSessionAgentsResult } from '../shared/agent-session/agent-discovery/agent-session-registered-agents.ts'
import assert from 'node:assert/strict'
import { eventually } from './chat-fixture.mjs'

async function setup(app, events, agent) {
  const registry = decodeAgentSessionAgentsResult(await app.session('agents', {}))
  const portable = agent === 'antigravity'
  const entry = registry.find((row) => row.agent === agent)
  assert.equal(entry.capabilities.fork, portable ? 'portable' : 'checkpoint')
  assert.equal(entry.capabilities.rewind, true)
  if (portable) {
    assert.equal(entry.capabilities.portableRewind, true)
  }

  const chat = await app.create(agent)
  const settings = await chat.read('options')
  assert.equal(settings.forkSupport, 'supported')
  assert.equal(settings.rewind.supported, true)
  assert.equal(!!settings.rewind.portable, portable)
  const send = async (text) => chat.done(await chat.send(text))
  const fork = (throughItemId) =>
    app.create(agent, {}, undefined, { sessionId: chat.sessionId, throughItemId })
  const latest = async () =>
    (await chat.history()).items.findLast((row) => row.body.role === 'assistant')
  await send('archived-before-clear')
  const archived = await latest()
  const oldFence = chat.current().fence
  assert.ok((await chat.mutate('conversationCommand', { command: 'clear' })).ok)
  await eventually(() => chat.current().fence !== oldFence, 'clear checkpoint')
  await assert.rejects(fork(archived.itemId), /unavailable/)
  const first = await chat.send('keep-这里')
  await chat.done(first)
  const retained = await latest()
  const reply = await chat.latestReply()
  await assert.rejects(fork(first), /assistant/)
  const source = portable
    ? undefined
    : (await events('claude')).findLast((e) => e.event === 'reply')
  const dropped = await chat.send('exclude-this')
  await chat.done(dropped)
  const child = await fork(retained.itemId)
  assert.equal(await child.latestReply(), reply)
  const inherited = await child.mutate('rewind', {
    itemId: first,
    expectedEpoch: (await child.history()).epoch
  })
  assert.equal(inherited.ok, false)
  assert.doesNotMatch(
    JSON.stringify((await child.history()).items),
    /archived-before-clear|exclude-this/
  )
  assert.match(await chat.latestReply(), /exclude-this/)
  const stale = chat.request('stale')
  const expectedEpoch = (await chat.history()).epoch
  const target = { itemId: dropped, expectedEpoch }
  assert.equal((await chat.mutate('rewind', { ...target, restoreFiles: true })).ok, false)
  const invalid = await chat.mutate('rewind', { ...target, expectedEpoch: '0' })
  assert.equal(invalid.ok, false)
  assert.match(await chat.latestReply(), /exclude-this/)
  const result = await chat.mutate('rewind', target)
  assert.ok(result.ok, JSON.stringify(result.refusal))
  await eventually(() => chat.current().epoch !== expectedEpoch, 'rewind checkpoint')
  assert.equal((await chat.wait(dropped, 0)).status, 'fenced')
  assert.equal((await app.session('send', stale)).refusal.code, 'agent_session_checkpoint_stale')
  assert.equal(await chat.latestReply(), reply)
  await child.stop()
  await chat.stop()

  return async (next) => {
    const sessions = new Set()
    for (const sid of [child.sessionId, chat.sessionId]) {
      const resumed = await next.observe(sid)
      assert.equal(await resumed.latestReply(), reply)
      await resumed.done(await resumed.send('branch-only'))
      if (portable) {
        const { sessionId, prompt } = (await events('agy')).findLast(
          (e) => e.msg?.method === 'session/prompt'
        ).msg.params
        assert.equal(prompt.length, 2)
        assert.match(prompt[0].text, /keep-这里/)
        assert.match(prompt[0].text, /"role":"assistant"/)
        assert.doesNotMatch(prompt[0].text, /archived-before-clear|exclude-this|branch-only/)
        assert.equal(prompt[1].text, 'branch-only')
        sessions.add(sessionId)
      } else {
        const { args } = (await events('claude')).findLast(
          (e) => e.event === 'launch' && e.sunshineSessionId === sid
        )
        assert.ok(args.includes('--fork-session'))
        assert.equal(args[args.indexOf('--resume') + 1], source.sessionId)
        assert.equal(args[args.indexOf('--resume-session-at') + 1], source.uuid)
        const session = args[args.indexOf('--session-id') + 1]
        assert.notEqual(session, source.sessionId)
        sessions.add(session)
      }
      const prompts = (await resumed.history()).items.filter((r) => r.body.role === 'user')
      assert.equal(prompts.at(-1).body.blocks[0].text, 'branch-only')
      await resumed.done(await resumed.send('follow-up'))
      assert.match(await resumed.latestReply(), /^(claude-)?echo:follow-up$/)
      await resumed.stop()
    }
    assert.equal(sessions.size, 2)
    console.log(
      'PASS',
      agent,
      'fork and rewind preserve only the selected context through restart and deliver once'
    )
  }
}

export async function prepareCheckpoints(app, events) {
  const claude = await setup(app, events, 'claude')
  const agy = await setup(app, events, 'antigravity')
  return async (next) => {
    await claude(next)
    await agy(next)
  }
}
