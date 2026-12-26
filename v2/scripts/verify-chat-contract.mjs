import { WorkerDockResult, WorkerDockSnapshot } from '../shared/orchestration/dock/worker-dock.ts'
import { isAgentLaunchResult } from '../shared/agent-launch/contracts/agent-launch-intent.ts'
import { verifyChatEnvironment } from './chat-environment.mjs'
import { verifyToolResults } from './chat-tools.mjs'
import { verifyNodeHistory } from './chat-vault-node.mjs'
import { verifyProviderHistory } from './chat-vault-files.mjs'
import { verifyNativeHistory, verifyVaultPrivacy } from './chat-vault.mjs'
import { verifyModelCatalog } from './chat-catalog.mjs'
import { verifyCodexSkills } from './chat-skills.mjs'
import { verifyMessageLimits } from './chat-limits.mjs'
import { verifyQueuedEdits } from './chat-queued-edits.mjs'
import { verifyTerminalStop } from './chat-terminal-stop.mjs'
import { verifyColdTerminals, verifyTerminalWire } from './chat-terminal.mjs'
import { verifyContext, verifyImages, verifyMail } from './chat-context.mjs'
import { verifyWorkers, verifyForks, verifyQueue, verifyRestart } from './chat-recovery.mjs'
import {
  verifyActivity,
  verifyQuestions,
  verifyAgySteering,
  verifyClaudeSteering,
  verifyFailure,
  verifyModes,
  verifyMessageOptions
} from './chat-interactions.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { daemonExecutable, temporaryRuntime, testEnvironment } from './live-daemon.mjs'
import { eventually, message, operation, startHost } from './chat-fixture.mjs'

const harnesses = resolve(import.meta.dirname, '../tests/harnesses')
const env = { ...testEnvironment(), PATH: `${harnesses}:${process.env.PATH}` }
await verifyChatEnvironment()
const host = await temporaryRuntime(false, env)
env.SUNSHINE_HARNESS_TRANSCRIPTS = host.home
env.SUNSHINE_HARNESS_LOG = join(host.home, 'harness.jsonl')
const cli = join(dirname(daemonExecutable()), 'sunshine')
async function events(agent) {
  return (await readFile(env.SUNSHINE_HARNESS_LOG, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((entry) => entry.harness === agent)
}
function invoke(command, args, exitCode, env = {}) {
  const { status, stdout, stderr } = spawnSync(cli, [command, ...args, '--json'], {
    env: { ...testEnvironment(host.home), SUNSHINE_USER_DATA: host.profile, ...env },
    encoding: 'utf8',
    timeout: 15000
  })
  assert.equal(status, exitCode, JSON.stringify({ args, stdout, stderr }))
  const parsed = JSON.parse(stdout || stderr)
  return parsed.ok ? parsed.result : parsed.error
}

const run = (args, exitCode = 0) => invoke('agent', args, exitCode)

async function verifyWorkerLaunch(app) {
  const leader = await app.create('claude')
  const coordinator = { SUNSHINE_SESSION_ID: leader.sessionId }
  const party = `orca_session_id:${leader.sessionId}`
  const worker = (args, code = 0, env = coordinator) => invoke('orchestration', args, code, env)
  const start = (agent, spec) => [
    'worker-start',
    '--agent',
    agent,
    '--worktree',
    'current',
    '--spec',
    spec
  ]
  const result = async (id, expected) =>
    eventually(async () => {
      const row = await app.call('orchestration.workerDockResult', { dispatch: id, party })
      if (row.outcome !== expected) {
        return null
      }
      WorkerDockResult.parse(row)
      return row
    }, 'worker result')
  for (const agent of ['codex', 'claude', 'agy']) {
    const id = operation()
    const args = start(agent, `task for ${agent}`)
    const active = worker([...args, '--request-id', id])
    assert.equal(active.depth, 1)
    assert.ok(
      active.dispatchId && active.runId && active.taskId && active.requestId && active.sessionId
    )
    assert.deepEqual(worker([...args, '--retry-request', id]), active)
    const wrong = worker([...start(agent, 'changed'), '--request-id', id], 1)
    assert.equal(wrong.code, 'idempotency_conflict')
    assert.equal(
      worker([...args, '--retry-request', operation()], 1).code,
      'agent_replay_unavailable'
    )
    const finished = await result(active.dispatchId, 'succeeded')
    assert.equal(finished.worktreeId, app.worktree.slice(3))
    assert.equal(finished.sessionId, active.sessionId)
    assert.ok(finished.summary.endsWith(`echo:task for ${agent}`), finished.summary)
    const page = await app.session('history', { sessionId: active.sessionId })
    assert.equal(page.page.items.filter((i) => i.body.role === 'user').length, 1)
    const nested = worker(start(agent, 'nested'), 1, { SUNSHINE_SESSION_ID: active.sessionId })
    assert.equal(nested.code, 'nested_worker_depth_exceeded')
  }
  const stopped = worker(start('codex', 'HOLD'))
  const stop = await app.call('orchestration.workerDockStop', {
    dispatch: stopped.dispatchId,
    party,
    requestId: operation()
  })
  assert.equal(stop.state, 'stopped')
  assert.equal(stop.dispatchId, stopped.dispatchId)
  assert.equal(worker(['worker-stop', '--dispatch-id', stopped.dispatchId]).alreadySettled, true)
  await result(stopped.dispatchId, 'stopped')
  const cancelled = run(['wait', stopped.requestId, '--timeout', '2'])
  assert.equal(cancelled.outcome, 'cancellation')
  const failed = worker(start('codex', 'FAIL'))
  const details = await result(failed.dispatchId, 'failed')
  assert.ok(details.body && !details.acknowledged)
  const pending = async () =>
    WorkerDockSnapshot.parse(
      await app.call('orchestration.workerDockRead', {
        party,
        currentOnly: true,
        includeRows: true
      })
    ).rows.find((e) => e.dispatchId === failed.dispatchId)
  const row = await pending()
  assert.equal(row.settlement, details.settlement)
  const clear = (settlement, source = party) =>
    app.call('orchestration.workerDockAcknowledge', {
      party: source,
      acknowledged: true,
      settlements: [{ dispatchId: row.dispatchId, settlement }]
    })
  await assert.rejects(clear('expired'))
  await assert.rejects(clear(row.settlement, 'orca_session_id:other'))
  assert.equal((await clear(row.settlement)).acknowledged, true)
  assert.equal(await pending(), undefined)
  const { taskId } = await app.call('orchestration.taskCreate', {
    runId: failed.runId,
    title: 'one task',
    body: 'HOLD'
  })
  const other = await app.connect()
  try {
    const request = { from: party, task: taskId, worktree: 'current', agent: 'codex' }
    const attempts = await Promise.allSettled([
      app.call('orchestration.workerStart', { ...request, requestId: operation() }),
      other.call('orchestration.workerStart', { ...request, requestId: operation() })
    ])
    const accepted = attempts.filter((a) => a.status === 'fulfilled')
    assert.equal(accepted.length, 1, JSON.stringify(attempts))
    const dispatch = accepted[0].value.dispatchId
    assert.equal(worker(['worker-stop', '--dispatch-id', dispatch]).state, 'stopped')
    await result(dispatch, 'stopped')
  } finally {
    other.close()
  }
  assert.equal(worker(start('missing', 'task'), 1).code, 'unsupported')
  assert.equal(worker(start('codex', ' '), 1).code, 'invalid_params')
  await leader.stop()
  console.log(
    'PASS real CLI worker start, task delivery to all adapters, settled results, stop, errors and replay'
  )
}

async function verifyTerminal(app) {
  for (const agent of ['codex', 'claude', 'antigravity']) {
    const tool = agent === 'antigravity' ? 'agy' : agent
    const prompt = `--help ' $(echo example)\nUnicode 你好 ${operation()}`
    const paneKey = `${randomUUID()}:${randomUUID()}`
    const launch = {
      agent,
      operationId: operation(),
      surface: 'terminal',
      presentation: 'focused',
      target: { kind: 'existing', worktree: app.worktree },
      launchSource: 'quick_command',
      paneKey,
      placement: { groupId: randomUUID() },
      prompt: { text: prompt, delivery: 'submit' }
    }
    const open = () => app.call('agent.launchReplay', launch)
    const [result, replay] = await Promise.all([open(), open()])
    assert.ok(isAgentLaunchResult(result), JSON.stringify(result))
    assert.deepEqual(replay, result)
    assert.equal(result.outcome.kind, 'terminal')
    assert.equal(result.outcome.paneKey, paneKey)
    assert.equal(result.worktreeId, app.worktree.slice(3))
    assert.equal(result.prompt.outcome, 'handed-to-terminal')
    assert.ok(result.placement.groupId)
    const handle = result.outcome.handle
    try {
      const launches = async () =>
        (await events(tool)).filter((e) => e.event === 'launch' && e.args.includes(prompt))
      const entry = await eventually(async () => (await launches())[0], `${tool} terminal command`)
      assert.equal(entry.cwd, app.cwd)
      assert.deepEqual(entry.args, [
        agent === 'antigravity' ? '--prompt-interactive' : '--',
        prompt
      ])
      await assert.rejects(
        app.call('agent.launchReplay', { ...launch, agent: agent === 'codex' ? 'claude' : 'codex' })
      )
      await assert.rejects(app.call('agent.launchReplay', { ...launch, operationId: operation() }))
      assert.equal((await launches()).length, 1)
    } finally {
      await app.call('terminal.stop', { handle })
    }
  }
  const args = [
    'launch',
    '--agent',
    'codex',
    '--surface',
    'terminal',
    '--worktree',
    app.worktree,
    '--prompt',
    'quick terminal'
  ]
  const result = run(args)
  assert.ok(isAgentLaunchResult(result))
  assert.deepEqual(run([...args, '--retry-launch', result.operationId]), result)
  assert.equal(run([...args, '--retry-launch', operation()], 1).code, 'agent_replay_unavailable')
  await app.call('terminal.stop', { handle: result.outcome.handle })
  console.log(
    'PASS CLI and desktop terminal launch, literal arguments, placement, replay and conflicts'
  )
}

async function verifyCli(app) {
  const args = [
    'launch',
    '--surface',
    'chat',
    '--agent',
    'codex',
    '--worktree',
    app.worktree,
    '--prompt',
    'first'
  ]
  const launched = run(args)
  assert.ok(launched.requestId)
  assert.ok(isAgentLaunchResult(launched))
  assert.equal(launched.outcome.kind, 'structured')
  assert.equal(launched.prompt.messageId, launched.requestId)
  const id = launched.sessionId
  const again = run([...args, '--retry-launch', launched.operationId])
  assert.equal(again.sessionId, id)
  assert.equal(again.requestId, launched.requestId)
  assert.equal(run([...args, '--retry-launch', operation()], 1).code, 'agent_replay_unavailable')
  const wait = (requestId, code = 0) => run(['wait', requestId, '--timeout', '1'], code)
  assert.equal(wait(launched.requestId).outcome, 'success')
  const send = ['send', id, 'second']
  const accepted = run(send)
  assert.equal(accepted.receipt.requestId, accepted.requestId)
  assert.equal(accepted.receipt.delivery, 'admitted_submitted')
  const retry = ['--retry-request', accepted.requestId]
  assert.deepEqual(run([...send, ...retry]), accepted)
  assert.equal(run(['send', id, 'third', ...retry], 1).code, 'agent_session_operation_conflict')
  assert.equal(run([...send, '--retry-request', operation()], 1).code, 'agent_replay_unavailable')
  assert.equal(wait(accepted.requestId).turn, 'own')
  assert.equal(wait(operation(), 1).status, 'unproven')
  const places = run(['show', id]).places
  assert.equal(places[0].lastAssistantMessage, 'codex-echo:second')
  assert.equal(run(['list']).agents.find((r) => r.orcaSessionId === id).state, 'done')
  const read = run(['read', '--id', id, '--limit', '2'])
  assert.equal(read.limited, true)
  assert.equal(read.state, 'done')
  assert.deepEqual(
    read.entries.map((e) => e.text),
    ['second', 'codex-echo:second']
  )
  assert.equal(run(['read', id]).entries.length, 4)
  const held = run(['send', id, 'HOLD'])
  assert.equal(wait(held.requestId, 2).stage, 'turn_running')
  const queued = run(['send', id, 'next'])
  assert.equal(queued.receipt.delivery, 'admitted_queued')
  const result = await app.call('agent.wait', { requestId: queued.requestId, timeoutMs: 10 })
  assert.equal(result.stage, 'queued')
  const steering = run(['send', '--id', id, '--text', 'change', '--now'])
  assert.equal(wait(steering.requestId).turn, 'shared')
  const opener = wait(held.requestId)
  assert.equal(opener.outcome, 'success')
  assert.equal(opener.turn, 'shared')
  assert.equal(wait(queued.requestId).turn, 'own')
  assert.equal(run(['show', id]).places[0].lastAssistantMessage, 'codex-echo:next')
  assert.equal(run(['wait', '--timeout', '1foo', held.requestId], 1).code, 'invalid_argument')
  console.log('PASS native CLI receipts, retries, listing, timeout, steering and queue')

  const chat = await app.observe(id)
  const busy = run(['send', id, 'HOLD'])
  const pending = run(['send', id, 'original', '--model', 'message-model', '--effort', 'high'])
  const edit = await chat.mutate('queuedMessageUpdate', {
    messageId: pending.receipt.chat.operationId,
    text: 'edited',
    expectedBodyFingerprint: pending.receipt.chat.fingerprint
  })
  assert.equal(edit.value?.status, 'updated')
  const checkEdited = () => {
    const verdict = wait(pending.requestId, 1)
    assert.equal(verdict.status, 'unproven')
    assert.equal(verdict.reason, 'edited')
  }
  checkEdited()
  const finish = run(['send', id, 'finish', '--now'])
  assert.equal(wait(finish.requestId).turn, 'shared')
  assert.equal(wait(busy.requestId).outcome, 'success')
  await eventually(
    async () => (await chat.latestReply()) === 'codex-echo:edited',
    'edited delivery'
  )
  checkEdited()
  const last = (await events('codex')).findLast((e) => e.msg?.method === 'turn/start').msg
  assert.equal(last.params.model, 'message-model')
  assert.equal(last.params.effort, 'high')
  await chat.stop()
  for (const text of ['/CLEAR  \n', '/new']) {
    assert.equal(run(['send', id, text], 1).code, 'agent_unavailable')
  }
  const compactCount = async () =>
    (await events('codex')).filter((e) => e.msg?.method === 'thread/compact/start').length
  const before = await compactCount()
  const compact = ['send', id, '/Compact']
  const receipt = run(compact)
  assert.equal(wait(receipt.requestId).outcome, 'success')
  assert.deepEqual(run([...compact, '--retry-request', receipt.requestId]), receipt)
  const prose = run(['send', id, '/compact details'])
  assert.equal(wait(prose.requestId).outcome, 'success')
  assert.equal(run(['show', id]).places[0].lastAssistantMessage, 'codex-echo:/compact details')
  assert.equal(await compactCount(), before + 1)
  console.log(
    'PASS edited CLI cards, original receipts, one-off settings and conversation commands'
  )
}

async function verifyDesktop(app, agent) {
  const firstMessage = { clientMessageId: operation(), body: message('initial') }
  const chat = await app.create(agent, {}, firstMessage)
  const { sessionId, history, done, checkOptions } = chat
  assert.equal(chat.result.value.firstMessage.clientMessageId, firstMessage.clientMessageId)
  assert.deepEqual(
    await app.session('create', { ...chat.params, tabPlacement: { groupId: randomUUID() } }),
    chat.result
  )
  await done(firstMessage.clientMessageId)
  assert.deepEqual(await chat.read('sendRecorded', { clientMessageId: operation() }), {
    recorded: false
  })
  assert.equal((await history()).items.length, 3)
  const stale = chat.request('out of date')
  stale.envelope.expectedRuntimeFence -= 1
  assert.equal((await app.session('send', stale)).refusal.code, 'agent_session_checkpoint_stale')
  const op = operation()
  const request = chat.request('repeat', op)
  const other = await app.connect()
  try {
    const responses = await Promise.all([
      app.session('send', request),
      other.call('agentSession.send', request)
    ])
    assert.equal(responses[0].ok, true)
    assert.deepEqual(responses[0], responses[1])
  } finally {
    other.close()
  }
  await done(op)
  assert.equal(
    (await app.session('send', chat.request('modified', op))).refusal.code,
    'agent_session_operation_conflict'
  )
  request.body.blocks[0].text = 'altered'
  assert.equal((await app.session('send', request)).refusal.code, 'agent_session_operation_invalid')
  assert.deepEqual(await chat.read('sendRecorded', { clientMessageId: op }), { recorded: true })
  const page = await history()
  assert.deepEqual(
    page.items.filter((e) => e.body.role === 'user').map((e) => e.body.blocks[0].text),
    ['initial', 'repeat']
  )
  assert.equal(page.items.filter((e) => e.body.role === 'assistant').length, 2)
  await eventually(() => chat.current().items.length === page.items.length, 'desktop history')
  assert.equal(chat.current().latestTurn.turn.outcome, 'success')
  assert.match(await chat.latestReply(), /echo:repeat$/)
  await checkOptions()
  assert.equal((await app.call('agent.show', { id: sessionId })).places[0].orcaSessionId, sessionId)
  await chat.stop()
  console.log(`PASS desktop ${agent} request builders, reducer, concurrent replay and history`)
}

let app
try {
  app = await startHost(host)
  await verifyColdTerminals(app)
  await verifyModelCatalog(app, events)
  await verifyCodexSkills(app, host.home, events)
  await verifyVaultPrivacy(app, host.home)
  await verifyTerminalStop(app, invoke)
  await verifyCli(app)
  await verifyTerminal(app)
  for (const agent of ['codex', 'claude', 'antigravity']) {
    await verifyDesktop(app, agent)
  }
  await verifyToolResults(app)
  await verifyQuestions(app)
  await verifyActivity(app)
  await verifyModes(app, events)
  await verifyMessageOptions(app, events)
  await verifyFailure(app)
  await verifyAgySteering(app)
  await verifyClaudeSteering(app)
  await verifyWorkers(app)
  await verifyWorkerLaunch(app)
  await verifyForks(app, events)
  await verifyContext(app, events)
  await verifyImages(app, events)
  await verifyMail(app)
  await verifyQueue(app)
  await verifyQueuedEdits(app, events)
  await verifyMessageLimits(app)
  await verifyNativeHistory(app)
  await verifyProviderHistory(app, host.home)
  await verifyNodeHistory(app, host.profile)
  const afterRestart = await verifyTerminalWire(app, invoke)
  await verifyRestart(app, host, events, afterRestart)
} finally {
  app?.close()
  await host.cleanup()
}
