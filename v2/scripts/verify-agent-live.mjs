import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { isCatalog } from '../desktop/chat/wire.ts'
import { terminalMultiplex } from '../desktop/terminal.ts'
import { getAgentForkArgv } from '../shared/agent-launch/startup/agent-resume-argv.ts'
import { AiVaultChatForkSourceSchema } from '../shared/ai-vault/contracts/ai-vault-chat-fork-contract.ts'
import { realHomeCodexResumeEnvDeletion } from '../shared/ai-vault/resume/ai-vault-resume-command.ts'
import { quotePosixShellUnlessPlain } from '../shared/shell/launch/shell-argument-quoting.ts'
import { TerminalStreamOpcode } from '../shared/terminal/stream/terminal-stream-protocol.ts'
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chatWorkspace, eventually, startHost } from './chat-fixture.mjs'
import { temporaryRuntime } from './live-daemon.mjs'
import { clients, localInference } from './live-inference.mjs'

async function verifyTerminalCopy(app, sessionId, executable) {
  const workspace = app.worktree.slice(3)
  const resume = await app.call('aiVault.prepareSessionResume', {
    sourceChat: { sessionId, workspaceId: workspace },
    executionHostId: 'local',
    fork: true
  })
  const source = AiVaultChatForkSourceSchema.parse(resume.cliForkSource)
  assert.equal(source.agent, 'codex')
  assert.equal(source.cwd, app.cwd)
  const argv = getAgentForkArgv('codex', { key: 'session_id', id: source.sessionId })
  const tabId = randomUUID()
  const leafId = randomUUID()
  const { terminal } = await app.call('terminal.create', {
    worktree: app.worktree,
    tabId,
    leafId,
    cwd: source.cwd,
    command: [executable, ...argv.slice(1)].map(quotePosixShellUnlessPlain).join(' '),
    ...(source.codexHome ? { env: { CODEX_HOME: source.codexHome } } : {}),
    ...realHomeCodexResumeEnvDeletion(source),
    startupCommandDelivery: 'shell-ready',
    windowTab: true,
    windowTabCreate: { type: 'createTerminalTab', workspace, tabId, leafId }
  })
  const connection = await app.connect()
  let error
  let output = ''
  const mux = terminalMultiplex(
    connection,
    () => {},
    (frame) => {
      if (
        [TerminalStreamOpcode.Output, TerminalStreamOpcode.SnapshotChunk].includes(frame.opcode)
      ) {
        output = (output + Buffer.from(frame.payload).toString()).slice(-200000)
      }
    },
    (cause) => {
      error = cause
    },
    randomUUID()
  )
  const handle = terminal.handle
  try {
    await mux.attach(1, handle, { cols: 89, rows: 44 })
    await eventually(
      async () => {
        if (error) {
          throw error
        }
        const { tail } = await app.call('terminal.read', { handle, screen: true })
        assert.ok(tail, 'The terminal disappeared while loading the Codex transcript')
        return (
          output.includes('SUN_READY') &&
          tail.some((line) => line.trim().length <= 18 && /SUN_READY[.!]?$/.test(line.trim()))
        )
      },
      'the original Codex response in the terminal',
      45000
    )
    console.log('PASS Codex terminal copy through desktop multiplex, PTY resize and screen read')
  } finally {
    await mux.close()
    connection.close()
    await app.call('terminal.stop', { handle })
  }
}

async function matchesProbeRead(app, chat, row) {
  const { pendingApprovals } = await app.call('orchestration.status')
  const entry = pendingApprovals.find(
    (a) => a.sessionId === chat.sessionId && a.approvalId === row.itemId
  )
  const request = entry?.request
  const tool = 'item/commandExecution/requestApproval'
  if (entry?.toolName !== tool || row.body.toolName !== tool || request?.kind !== 'command') {
    return false
  }
  const file = resolve(app.cwd, 'sunshine-probe.txt')
  const actions = request.commandActions
  const command = 'cat sunshine-probe.txt'
  return (
    request.environmentId === 'local' &&
    request.cwd === app.cwd &&
    request.command === row.body.title &&
    [command, "/bin/bash -lc 'cat sunshine-probe.txt'"].includes(request.command) &&
    !request.networkApprovalContext &&
    !request.additionalPermissions &&
    request.availableDecisions?.includes('accept') &&
    row.body.options.some((o) => o.id === 'accept' && o.intent === 'allow_once') &&
    Array.isArray(actions) &&
    actions.length === 1 &&
    actions[0].type === 'read' &&
    actions[0].command === command &&
    actions[0].path === file &&
    (await lstat(file)).isFile() &&
    (await realpath(file)) === file
  )
}

async function sendAndWait(chat, prompt, readProbe) {
  let approved = false
  const requestId = await chat.send(prompt)
  assert.deepEqual(await chat.read('sendRecorded', { clientMessageId: requestId }), {
    recorded: true
  })
  const start = Date.now()
  for (;;) {
    const result = await chat.wait(requestId, 1500)
    if (result.status === 'done') {
      assert.equal(result.outcome, 'success', result.message)
      break
    }
    assert.equal(result.status, 'timed_out', 'Unexpected wait verdict')
    if (result.blockedOn) {
      const row = await chat.pending()
      if (
        !approved &&
        readProbe &&
        row.body.kind === 'approval' &&
        (await matchesProbeRead(readProbe, chat, row))
      ) {
        const result = await chat.mutate('respondToApproval', {
          itemId: row.itemId,
          expectedRevision: row.revision,
          selectedOptionId: 'accept'
        })
        assert.equal(result.ok, true)
        approved = true
        console.log('PASS Codex one-time approval for the exact temporary file read')
        continue
      }
      const questions = row.body.questions
      const choice = questions?.[0]?.options?.find(
        (o) => o.label === process.env.SUNSHINE_TEST_LLM_MODEL
      )
      if (row.body.kind !== 'question' || questions?.length !== 1 || !choice) {
        await chat.mutate('cancel')
        throw new Error('The provider requested unanticipated input. No permission was granted.')
      }
      const answer = await chat.mutate('respondToQuestion', {
        itemId: row.itemId,
        expectedRevision: row.revision,
        answers: [{ questionId: questions[0].id, optionIds: [choice.id] }]
      })
      assert.ok(answer.ok, 'Provider rejected the local model selection')
    }
    if (Date.now() - start > 1200000) {
      await chat.mutate('cancel')
      throw new Error('Timed out waiting for local generation')
    }
  }
  return requestId
}

async function verifyFileRead(app, agent, chat) {
  const code = randomUUID().slice(0, 8).toUpperCase()
  const file = resolve(app.cwd, 'sunshine-probe.txt')
  await writeFile(file, `${code}\n`, { mode: 0o600, flag: 'wx' })
  const instruction = {
    codex: 'Use the shell tool to run exactly cat sunshine-probe.txt in the current directory.',
    claude: `Use only the Read tool to read the file ${file}.`,
    antigravity: `Use only the view_file tool to read the file ${file}.`
  }[agent]
  const before = (await chat.history()).items
  const prior = new Set(before.map((item) => item.itemId))
  const prompt = `${instruction} Reply with just the single line from that file. Do not read other files, make changes or use the network.`
  const allowRead = agent === 'codex' && process.argv.includes('--allow-probe-read')
  await sendAndWait(chat, prompt, allowRead ? app : undefined)
  const rows = (await chat.history()).items.filter((item) => !prior.has(item.itemId))
  const calls = rows.filter((row) => row.body.kind === 'tool-call')
  const read = calls.find(
    (row) => row.body.state === 'completed' && row.body.output?.head.includes(code)
  )
  assert.ok(read, 'Expected a completed tool call with the fresh file contents')
  const { item } = await chat.read('item', { itemId: read.itemId })
  const { output } = item.body
  assert.equal(output.head, read.body.output.head)
  assert.equal(output.byteLength, Buffer.byteLength(output.head))
  assert.equal(output.digest, createHash('sha256').update(output.head).digest('hex'))
  assert.equal(output.truncated, false)
  assert.ok(
    (await chat.latestReply()).includes(code),
    'The reply must contain the random value stored only in the file'
  )
  assert.equal(await readFile(file, 'utf8'), `${code}\n`)
  console.log(
    'PASS',
    agent,
    'read a temporary workspace file with a real tool and returned the unseen value'
  )
}

async function readCursor(profile, id) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(resolve(profile, 'agent-journals.db'), { readOnly: true })
  try {
    const row = db.prepare('SELECT resume_cursor_json FROM sessions WHERE session_id=?').get(id)
    return JSON.parse(row.resume_cursor_json)
  } finally {
    db.close()
  }
}

async function providerSession(profile, agent, id) {
  const key = { codex: 'threadId', claude: 'claudeSessionId', antigravity: 'sessionId' }[agent]
  const providerId = (await readCursor(profile, id))[key]
  assert.ok(providerId, 'Missing saved provider session')
  return providerId
}

async function verifyCheckpoints(app, profile, agent, chat, original, messages) {
  const prompt = 'Respond only with SUN_BRANCH. Do not read any files, use tools, or run commands.'
  const child = await app.create(agent, {}, undefined, {
    sessionId: chat.sessionId,
    throughItemId: messages[1].itemId
  })
  const check = async (copy) => {
    await sendAndWait(copy, prompt)
    const items = (await copy.history()).items.filter((r) => r.body.kind === 'message')
    assert.equal(items.length, 4)
    assert.deepEqual(
      items.slice(0, 2).map((r) => r.body),
      messages.slice(0, 2).map((r) => r.body)
    )
    assert.equal(items[2].body.blocks[0].text, prompt)
    assert.match((await copy.latestReply()).trim(), /^SUN_BRANCH[.!]?$/)
    const cursor = await readCursor(profile, copy.sessionId)
    assert.equal(cursor.portableThrough, undefined)
    if (agent === 'claude') {
      const transcript = (await readFile(cursor.transcriptPath, 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((row) => row.type === 'user' || row.type === 'assistant')
        .map((row) => JSON.stringify(row.message.content))
        .join('\n')
      assert.match(transcript, /SUN_READY/)
      assert.doesNotMatch(transcript, /SUN_AGAIN/)
      assert.match(transcript, /SUN_BRANCH/)
    }
    return providerSession(profile, agent, copy.sessionId)
  }
  try {
    assert.match((await child.latestReply()).trim(), /^SUN_READY[.!]?$/)
    const branch = await check(child)
    assert.notEqual(branch, original)
    assert.match((await chat.latestReply()).trim(), /^SUN_AGAIN[.!]?$/)
    console.log('PASS', agent, 'independent fork at an earlier reply and live follow-up')
    const before = (await chat.history()).epoch
    const result = await chat.mutate('rewind', {
      itemId: messages[2].itemId,
      expectedEpoch: before
    })
    assert.ok(result.ok, JSON.stringify(result.refusal))
    await eventually(() => chat.current().epoch !== before, 'rewound live conversation')
    assert.match((await chat.latestReply()).trim(), /^SUN_READY[.!]?$/)
    assert.equal((await chat.wait(messages[2].itemId, 0)).status, 'fenced')
    const rewind = await check(chat)
    assert.notEqual(branch, rewind)
    if (agent !== 'codex') {
      assert.notEqual(rewind, original)
    }
    console.log('PASS', agent, 'rewind, old receipt fenced and live follow-up')
  } finally {
    await child.stop()
  }
}

const name = process.argv.slice(2).find((arg) => !arg.startsWith('--'))
const requested = name === 'agy' ? 'antigravity' : name
const selected = requested ? [requested] : clients
if (process.argv.includes('--allow-probe-read')) {
  assert.ok(
    requested === 'codex' && process.argv.includes('--read-file'),
    'Use --allow-probe-read only with codex --read-file'
  )
}
if (process.argv.includes('--catalog-only')) {
  assert.ok(
    !process.argv
      .slice(2)
      .some((option) =>
        ['--restart', '--checkpoints', '--terminal', '--read-file'].includes(option)
      ),
    'Use --catalog-only without conversation checks'
  )
}
for (const agent of selected) {
  const inference = localInference(agent)
  const host = await temporaryRuntime(false, inference.env)
  let app
  try {
    await inference.setup(host.home, chatWorkspace)
    app = await startHost(host)
    const paths = await app.call('cli.localAgentPaths')
    assert.equal(paths[agent]?.state, 'found', `Missing local CLI for ${agent}`)
    const executable = await realpath(paths[agent].executablePath)
    const harnesses = resolve(import.meta.dirname, '../tests/harnesses')
    assert.ok(
      !executable.startsWith(`${harnesses}/`),
      'Remove test harnesses from PATH for live inference'
    )
    console.log('Testing', agent, 'with', executable)
    const chat = await app.create(agent)
    if (process.argv.includes('--catalog-only')) {
      const request = { agent, waitForListing: true }
      const listing = await app.call('agentSession.modelCatalog', {
        ...request,
        worktree: app.worktree
      })
      assert.ok(isCatalog(listing) && listing.origin === 'probe' && listing.models.length > 0)
      const session = { ...request, sessionId: chat.sessionId }
      assert.deepEqual(await app.call('agentSession.modelCatalog', session), listing)
      const fresh = await app.call('agentSession.modelCatalog', { ...session, relist: true })
      assert.ok(isCatalog(fresh) && fresh.origin === 'probe' && fresh.models.length > 0)
      assert.ok(fresh.fetchedAt > listing.fetchedAt)
      assert.equal((await chat.history()).items.length, 0)
      await chat.stop()
      console.log(
        'PASS',
        agent,
        'model discovery and refresh before the first turn in settings and chat, count',
        fresh.models.length
      )
      continue
    }
    const prompt = 'Respond only with SUN_READY. Do not read any files, use tools, or run commands.'
    const requestId = await sendAndWait(chat, prompt)
    const page = await chat.history()
    const rows = page.items.filter((r) => r.body.kind === 'message')
    assert.deepEqual(
      rows.map((r) => r.body.role),
      ['user', 'assistant']
    )
    const text = (row) =>
      row.body.blocks
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('')
        .trim()
    assert.equal(text(rows[0]), prompt)
    assert.match(text(rows[1]), /^SUN_READY[.!]?$/)
    await eventually(
      () => !chat.current().working && chat.current().items.length === page.items.length,
      'desktop completion'
    )
    const assistant = chat.current().items.filter((item) => item.body.role === 'assistant')
    assert.equal(assistant.length, 1)
    assert.equal(text(assistant[0]), text(rows[1]))
    assert.equal(chat.current().latestTurn.turn.outcome, 'success')
    await chat.checkOptions()
    if (agent === 'codex' && process.argv.includes('--terminal')) {
      await verifyTerminalCopy(app, chat.sessionId, paths.codex.executablePath)
    }
    const restart = process.argv.includes('--restart') || process.argv.includes('--checkpoints')
    const readProbe = process.argv.includes('--read-file')
    if (readProbe && !restart) {
      await verifyFileRead(app, agent, chat)
    }
    await chat.stop()
    console.log('PASS', agent, 'live CLI, local model, stream, receipt and persisted reply')
    if (restart) {
      const original = await providerSession(host.profile, agent, chat.sessionId)
      app.close()
      await host.stop()
      app = await startHost(host, true)
      const resumed = await app.observe(chat.sessionId)
      assert.equal((await resumed.wait(requestId, 0)).outcome, 'success')
      assert.equal((await resumed.latestReply()).trim(), text(rows[1]))
      const followUp =
        'Respond only with SUN_AGAIN. Do not read any files, use tools, or run commands.'
      await sendAndWait(resumed, followUp)
      const messages = (await resumed.history()).items.filter((r) => r.body.kind === 'message')
      assert.deepEqual(
        messages.map((r) => r.body.role),
        ['user', 'assistant', 'user', 'assistant']
      )
      assert.equal(text(messages[0]), prompt)
      assert.equal(text(messages[1]), text(rows[1]))
      assert.equal(text(messages[2]), followUp)
      assert.match(text(messages[3]), /^SUN_AGAIN[.!]?$/)
      assert.equal(await providerSession(host.profile, agent, chat.sessionId), original)
      await eventually(
        () => !resumed.current().working && resumed.current().latestTurn.turn.outcome === 'success',
        'resumed turn'
      )
      console.log(
        'PASS',
        agent,
        'daemon restart, same provider session, second reply, intact history'
      )
      if (process.argv.includes('--checkpoints')) {
        await verifyCheckpoints(app, host.profile, agent, resumed, original, messages)
      }
      if (readProbe) {
        await verifyFileRead(app, agent, resumed)
      }
      await resumed.stop()
    }
  } finally {
    app?.close()
    await host.cleanup()
  }
}
