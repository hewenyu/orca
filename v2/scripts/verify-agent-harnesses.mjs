import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { connectDesktop } from './live-session.mjs'
import { daemonExecutable, testEnvironment } from './live-daemon.mjs'

const root = resolve(import.meta.dirname, '../..')
const harnessDir = join(root, 'v2/tests/harnesses')
const daemonBin = daemonExecutable()
const cliBin = resolve(daemonBin, '../sunshine')

function readHarnessLog(logFile) {
  if (!existsSync(logFile)) {
    return []
  }
  return readFileSync(logFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

async function waitFor(fn, desc, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const val = await fn()
    if (val) {
      return val
    }
    await delay(40)
  }
  throw new Error(`Timed out waiting for ${desc}`)
}

function parseHookEndpoint(profile) {
  const ep = readFileSync(join(profile, 'agent-hook-endpoint.sh'), 'utf8')
  const port = ep.match(/^SUNSHINE_AGENT_HOOK_PORT=(\d+)$/m)?.[1]
  const token = ep.match(/^SUNSHINE_AGENT_HOOK_TOKEN=(.+)$/m)?.[1]
  assert.ok(port && token, 'Missing agent-hook-endpoint.sh fields')
  return { port: Number(port), token: token.trim() }
}

async function postHook(port, token, path, body) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Orca-Agent-Hook-Token': token
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })
  return { status: res.status, text: await res.text() }
}

async function run() {
  const home = mkdtempSync(join(tmpdir(), 'sunshine-harness-'))
  const profile = join(home, '.sunshine')
  const cwd = join(home, 'repo')
  const geminiDir = join(home, '.gemini')
  const logFile = join(home, 'harness.jsonl')
  mkdirSync(cwd, { recursive: true })
  mkdirSync(join(geminiDir, 'auth'), { recursive: true })
  mkdirSync(join(geminiDir, 'skills'), { recursive: true })
  mkdirSync(join(geminiDir, 'mcp'), { recursive: true })
  writeFileSync(join(geminiDir, 'auth/token.json'), '{}')
  writeFileSync(join(geminiDir, 'mcp/do-not-link.json'), '{}')

  const oldHook = join(profile, 'hook-spool', '100-claude.json')
  const approval = (session_id) => ({
    hook_event_name: 'PermissionRequest',
    session_id,
    tool_name: 'Write'
  })
  mkdirSync(join(profile, 'hook-spool'), { recursive: true })
  writeFileSync(oldHook, JSON.stringify(approval('previous-run')))
  const env = {
    ...testEnvironment(home),
    SUNSHINE_USER_DATA: profile,
    ORCA_USER_DATA: profile,
    ORCA_BACKGROUND_LAUNCH: '1',
    SUNSHINE_HARNESS_LOG: logFile,
    CODEX_HOME: join(home, 'alt-codex'),
    ORCA_CODEX_HOME: join(home, 'alt-orca-codex'),
    PATH: `${harnessDir}:${process.env.PATH}`
  }

  const daemon = spawn(daemonBin, ['--profile', profile], {
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  daemon.stderr.on('data', (chunk) => process.stderr.write(chunk))
  let client
  try {
    await waitFor(() => existsSync(join(profile, 'sunshine-runtime.json')), 'sunshined startup')
    daemon.stdout.resume()
    assert.ok(!existsSync(oldHook), 'Offline hook spool was not drained')
    const meta = JSON.parse(readFileSync(join(profile, 'sunshine-runtime.json'), 'utf8'))
    const wsEndpoint = meta.transports.find((t) => t.kind === 'websocket').endpoint
    client = await connectDesktop(`${wsEndpoint}/local-ws`, {
      Authorization: `Bearer ${meta.authToken}`
    })

    // 1. Verify inert stdio MCP responder (`sunshine mcp connect`) and stripped CLI refusals before --help.
    const stripped = spawnSync(cliBin, ['browser', '--help', '--json'], { env, encoding: 'utf8' })
    assert.notEqual(stripped.status, 0, 'stripped browser --help must exit non-zero')
    const strippedJson = JSON.parse(stripped.stdout)
    assert.equal(strippedJson.ok, false)
    assert.equal(strippedJson.error.code, 'phase1_surface_disabled')

    const mcpOut = execFileSync(
      cliBin,
      ['mcp', 'connect', '--id', 'test', '--agent', 'antigravity'],
      {
        env,
        input:
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })}\n` +
          `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`,
        encoding: 'utf8'
      }
    )
    const mcpLines = mcpOut
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    assert.deepEqual(mcpLines[1].result, { tools: [] })
    console.log('PASS stripped CLI refusal before --help and inert sunshine mcp connect')

    // 2. Verify agy ACP adapter invariants end-to-end.
    const agyCreated = await client.call('agentSession.create', {
      agent: 'antigravity',
      cwd,
      mode: 'full-access',
      systemPrompt: 'SUNSHINE_SYS_APPEND'
    })
    assert.equal(agyCreated.started, true, `agy failed to start: ${agyCreated.startError}`)
    const agySid = agyCreated.sessionId
    const agyLaunch = await waitFor(
      () => readHarnessLog(logFile).find((e) => e.harness === 'agy' && e.event === 'launch'),
      'agy launch log'
    )
    assert.equal(agyLaunch.args[0], 'acp')
    const appDataFlag = agyLaunch.args[agyLaunch.args.indexOf('--app-data-dir') + 1]
    assert.equal(
      appDataFlag.startsWith('/'),
      false,
      `agy --app-data-dir must be relative, got ${appDataFlag}`
    )
    assert.equal(agyLaunch.hasAuthLink, true, 'agy slot must symlink shared auth')
    assert.equal(agyLaunch.hasMcpSymlink, false, 'agy slot must NEVER symlink mcp/')

    const agyInit = await waitFor(
      () =>
        readHarnessLog(logFile).find((e) => e.harness === 'agy' && e.msg?.method === 'initialize'),
      'agy initialize'
    )
    assert.equal(agyInit.msg.params.clientCapabilities.fs.readTextFile, false)
    assert.equal(agyInit.msg.params.clientCapabilities.fs.writeTextFile, false)
    assert.equal(agyInit.msg.params.clientCapabilities.terminal, false)
    assert.deepEqual(agyInit.msg.params.clientCapabilities.elicitation, { form: {} })

    const agyNew = await waitFor(
      () =>
        readHarnessLog(logFile).find((e) => e.harness === 'agy' && e.msg?.method === 'session/new'),
      'agy session/new'
    )
    assert.equal(agyNew.msg.params._meta?.antigravity?.systemPrompt?.append, 'SUNSHINE_SYS_APPEND')

    // interaction_* must NEVER be auto-approved even in full-access mode.
    await client.call('agentSession.send', { sessionId: agySid, text: 'TRIGGER_INTERACTION' })
    const agyQuestion = await waitFor(async () => {
      const h = await client.call('agentSession.history', { sessionId: agySid })
      const items = h.page?.items || h.items || []
      return items.find((i) => i.kind === 'question' || i.body?.kind === 'question')
    }, 'agy interaction question in journal')
    const agyApprovalId =
      agyQuestion.approvalId || agyQuestion.body?.approvalId || agyQuestion.itemId
    await delay(120)
    const prematureReply = readHarnessLog(logFile).find(
      (e) => e.harness === 'agy' && e.msg?.id === 901
    )
    assert.equal(
      prematureReply,
      undefined,
      'interaction_* must NOT be auto-approved in full-access'
    )

    await client.call('agentSession.respondToQuestion', {
      sessionId: agySid,
      approvalId: agyApprovalId,
      selectedOptionId: 'opt_yes'
    })
    const agyAnswer = await waitFor(
      () => readHarnessLog(logFile).find((e) => e.harness === 'agy' && e.msg?.id === 901),
      'agy interaction answer delivered'
    )
    assert.equal(agyAnswer.msg.result.outcome.optionId, 'opt_yes')

    // /hook/antigravity: PreToolUse 0 bytes + swarm_wait latch + Stop {"decision":""} + /btw presence gate.
    const hook = parseHookEndpoint(profile)
    const agyAppData = join(geminiDir, appDataFlag)
    mkdirSync(join(agyAppData, 'presence'), { recursive: true })
    writeFileSync(join(agyAppData, 'presence/cid-1.lock'), '1')
    const pre = await postHook(hook.port, hook.token, '/hook/antigravity', {
      hook_event_name: 'PreToolUse',
      conversation_id: 'cid-1',
      app_data_dir: agyAppData,
      tool_name: 'swarm_wait'
    })
    assert.equal(pre.text, '', 'agy PreToolUse must output 0 bytes')
    const stop = await postHook(hook.port, hook.token, '/hook/antigravity', {
      hook_event_name: 'Stop',
      conversation_id: 'cid-1',
      app_data_dir: agyAppData,
      fullyIdle: true
    })
    assert.equal(stop.text, '{"decision":""}', 'agy Stop must output {"decision":""}')
    const snap = await client.call('agentStatus.getSnapshot', {})
    const cidRow = snap.find((s) => s.sessionId === 'cid-1')
    assert.equal(cidRow?.state, 'working', 'swarm_wait latch must keep state working')
    const btw = await postHook(hook.port, hook.token, '/hook/antigravity', {
      hook_event_name: 'Stop',
      conversation_id: 'btw-ghost',
      app_data_dir: agyAppData
    })
    assert.equal(btw.text, '', '/btw without presence lock must be ignored')
    const snapAfterBtw = await client.call('agentStatus.getSnapshot', {})
    assert.equal(
      snapAfterBtw.find((s) => s.sessionId === 'btw-ghost'),
      undefined
    )
    console.log(
      'PASS agy ACP harness (args, symlinks, caps, interaction_*, PreToolUse/Stop, swarm_wait, /btw)'
    )

    // 3. Verify codex app-server adapter invariants end-to-end.
    const codexAsk = await client.call('agentSession.create', {
      agent: 'codex',
      cwd,
      mode: 'ask'
    })
    assert.equal(codexAsk.started, true)
    const codexAskLaunch = await waitFor(
      () => readHarnessLog(logFile).find((e) => e.harness === 'codex' && e.event === 'launch'),
      'codex ask launch'
    )
    const cFlagIdx = codexAskLaunch.args.indexOf('-c')
    assert.ok(cFlagIdx !== -1)
    assert.match(
      codexAskLaunch.args[cFlagIdx + 1],
      /^hooks\.state=\{"sunshine-tui"=\{enabled=false\}\}$/
    )
    const codexInit = await waitFor(
      () =>
        readHarnessLog(logFile).find(
          (e) => e.harness === 'codex' && e.msg?.method === 'initialize'
        ),
      'codex initialize'
    )
    assert.deepEqual(codexInit.msg.params.extensions, { 'openai/standard-form-input': {} })
    await waitFor(
      () =>
        readHarnessLog(logFile).find(
          (e) => e.harness === 'codex' && e.msg?.method === 'initialized'
        ),
      'codex initialized notification'
    )
    const codexAskThread = await waitFor(
      () =>
        readHarnessLog(logFile).find(
          (e) => e.harness === 'codex' && e.msg?.method === 'thread/start'
        ),
      'codex ask thread/start'
    )
    assert.equal(codexAskThread.msg.params.sandbox, 'read-only')

    const sentToCodex = await client.call('agentSession.send', {
      sessionId: codexAsk.sessionId,
      text: 'TRIGGER_USER_INPUT'
    })
    const codexQ = await waitFor(async () => {
      const h = await client.call('agentSession.history', { sessionId: codexAsk.sessionId })
      const items = h.page?.items || h.items || []
      return items.find((i) => i.kind === 'question' || i.body?.kind === 'question')
    }, 'codex requestUserInput item')
    const codexReqId = codexQ.requestId || codexQ.body?.requestId || codexQ.itemId
    await client.call('agentSession.respondToQuestion', {
      sessionId: codexAsk.sessionId,
      requestId: codexReqId,
      questionId: 'q1',
      answer: 'alpha'
    })
    await delay(100)
    assert.equal(
      readHarnessLog(logFile).find((e) => e.harness === 'codex' && e.msg?.id === 701),
      undefined,
      'batched requestUserInput must wait for all questions before sending response'
    )
    await client.call('agentSession.respondToQuestion', {
      sessionId: codexAsk.sessionId,
      requestId: codexReqId,
      questionId: 'q2',
      answer: 'beta'
    })
    const codexBatch = await waitFor(
      () => readHarnessLog(logFile).find((e) => e.harness === 'codex' && e.msg?.id === 701),
      'codex batched response'
    )
    assert.deepEqual(codexBatch.msg.result.answers, {
      q1: { answers: ['alpha'] },
      q2: { answers: ['beta'] }
    })

    const verdict = await client.call('agent.wait', {
      requestId: sentToCodex.requestId,
      timeoutMs: 10000
    })
    assert.equal(verdict.status, 'done')
    assert.equal(verdict.outcome, 'success')
    await client.call('agentSession.rewind', {
      sessionId: codexAsk.sessionId,
      beforeTurnId: 'turn_1'
    })
    const codexRevert = await waitFor(
      () =>
        readHarnessLog(logFile).find(
          (e) => e.harness === 'codex' && e.msg?.method === 'thread/revert'
        ),
      'codex thread/revert'
    )
    assert.equal(codexRevert.msg.params.beforeTurnId, 'turn_1')

    const codexFull = await client.call('agentSession.create', {
      agent: 'codex',
      cwd,
      mode: 'full-access'
    })
    assert.equal(codexFull.started, true)
    const fullThread = await waitFor(
      () =>
        readHarnessLog(logFile).find(
          (e) =>
            e.harness === 'codex' &&
            e.msg?.method === 'thread/start' &&
            e.msg.params.sandbox === 'danger-full-access'
        ),
      'codex full-access thread/start'
    )
    assert.equal(
      'approvalsReviewer' in fullThread.msg.params,
      false,
      'full-access must omit approvalsReviewer'
    )
    assert.equal(fullThread.msg.params.approvalPolicy, 'never')
    console.log(
      'PASS codex app-server harness (inline hooks.state, initialized, ask/full-access, batched input, revert)'
    )

    // 4. Verify claude stream-json adapter invariants end-to-end.
    const claudeCreated = await client.call('agentSession.create', {
      agent: 'claude',
      cwd,
      mode: 'full-access'
    })
    assert.equal(claudeCreated.started, true)
    const claudeLaunch = await waitFor(
      () => readHarnessLog(logFile).find((e) => e.harness === 'claude' && e.event === 'launch'),
      'claude launch'
    )
    assert.equal(claudeLaunch.entrypoint, 'sunshine')
    assert.equal(claudeLaunch.emitStateEvents, '1')
    assert.equal(claudeLaunch.args.includes('--await-initialize'), true)
    assert.equal(claudeLaunch.args.includes('--session-id'), true)

    await assert.rejects(
      client.call('agentSession.send', { sessionId: claudeCreated.sessionId, text: '/clear' }),
      /blocked_command|Cannot send \/clear/
    )

    await client.call('agentSession.send', {
      sessionId: claudeCreated.sessionId,
      text: 'TRIGGER_EXIT_PLAN'
    })
    const claudeExit = await waitFor(async () => {
      const h = await client.call('agentSession.history', { sessionId: claudeCreated.sessionId })
      const items = h.page?.items || h.items || []
      return items.find((i) => i.toolName === 'ExitPlanMode' || i.body?.toolName === 'ExitPlanMode')
    }, 'claude ExitPlanMode approval')
    await delay(120)
    assert.equal(
      readHarnessLog(logFile).find(
        (e) => e.harness === 'claude' && e.msg?.response?.request_id === 'req_exit_plan_1'
      ),
      undefined,
      'ExitPlanMode must NOT be auto-approved in full-access'
    )
    const claudeAid = claudeExit.approvalId || claudeExit.body?.approvalId || claudeExit.itemId
    await client.call('agentSession.respondToApproval', {
      sessionId: claudeCreated.sessionId,
      approvalId: claudeAid,
      selectedOptionId: 'allow'
    })
    await waitFor(
      () =>
        readHarnessLog(logFile).find(
          (e) =>
            e.harness === 'claude' &&
            e.msg?.type === 'control_request' &&
            e.msg.request?.subtype === 'set_permission_mode'
        ),
      'immediate set_permission_mode after ExitPlanMode'
    )

    // Held /hook/claude PermissionRequest resolved via orchestration.approvalAnswer.
    const hookReq = postHook(hook.port, hook.token, '/hook/claude', approval('claude-hook-sess'))
    const pendingHook = await waitFor(async () => {
      const snapRes = await client.call('orchestration.status', {})
      const approvals = snapRes.pendingApprovals || []
      return approvals.find((a) => a.sessionId === 'claude-hook-sess')
    }, 'held Claude PermissionRequest in WorkerDock').catch(async () => {
      // Fallback: inspect via workerApprovalsSubscribe.
      let found
      const stop = client.subscribe(
        'orchestration.workerApprovalsSubscribe',
        {},
        (ev) => {
          const list = ev.approvals || ev.items || []
          found = list.find((a) => a.sessionId === 'claude-hook-sess') || found
        },
        () => {}
      )
      try {
        return await waitFor(() => found, 'held Claude PermissionRequest via subscription')
      } finally {
        await stop()
      }
    })
    await client.call('orchestration.approvalAnswer', {
      approvalId: pendingHook.approvalId,
      selectedOptionId: 'allow'
    })
    const hookResp = await hookReq
    assert.equal(JSON.parse(hookResp.text).hookSpecificOutput.decision.behavior, 'allow')
    console.log(
      'PASS claude stream-json harness (entrypoint, --await-initialize, /clear block, ExitPlanMode, held PermissionRequest)'
    )

    // 5. Verify strict Two-Layer Orchestration guard refusals through real CLI against a persisted L2 dispatch row.
    const runRes = await client.call('orchestration.runCreate', { title: 'two-layer-guard-test' })
    const taskRes = await client.call('orchestration.taskCreate', {
      runId: runRes.runId,
      title: 'l2-worker-task'
    })
    await client.call('orchestration.workerStart', {
      runId: runRes.runId,
      taskId: taskRes.taskId,
      dispatchId: 'disp-l2-test',
      sessionId: 'sess-l2-worker',
      handle: 'handle-l2-worker',
      coordinatorAddress: 'sunshine_session_id:leader-1'
    })
    const wEnv = {
      ...env,
      SUNSHINE_SESSION_ID: 'sess-l2-worker',
      ORCA_SESSION_ID: 'sess-l2-worker',
      SUNSHINE_TERMINAL_HANDLE: 'handle-l2-worker',
      ORCA_TERMINAL_HANDLE: 'handle-l2-worker'
    }
    const nested = spawnSync(
      cliBin,
      ['orchestration', 'worker-start', '--spec', 'nested', '--json'],
      { env: wEnv, encoding: 'utf8' }
    )
    assert.notEqual(nested.status, 0, 'L2 worker-start must be refused')
    const nestedJson = JSON.parse(nested.stdout)
    assert.equal(nestedJson.error.code, 'nested_worker_depth_exceeded')

    const w2w = spawnSync(cliBin, ['agent', 'send', agySid, 'peer-chat', '--json'], {
      env: wEnv,
      encoding: 'utf8'
    })
    assert.notEqual(w2w.status, 0, 'L2 agent send must be refused')
    const w2wJson = JSON.parse(w2w.stdout)
    assert.equal(w2wJson.error.code, 'phase1_surface_disabled')

    const stopOther = spawnSync(
      cliBin,
      ['orchestration', 'worker-stop', '--dispatch-id', 'other-worker', '--json'],
      { env: wEnv, encoding: 'utf8' }
    )
    assert.notEqual(stopOther.status, 0, 'L2 worker-stop must be refused')
    const stopJson = JSON.parse(stopOther.stdout)
    assert.equal(stopJson.error.code, 'two_layer_topology_violation')
    console.log(
      'PASS strict two-layer CLI guard refusals (nested_worker_depth_exceeded, phase1_surface_disabled, two_layer_topology_violation)'
    )

    const waiting = postHook(hook.port, hook.token, '/hook/claude', approval('shutdown'))
    await waitFor(async () => {
      const { pendingApprovals } = await client.call('orchestration.status', {})
      return pendingApprovals?.some((a) => a.sessionId === 'shutdown')
    }, 'pending Claude permission at shutdown')
    daemon.kill('SIGTERM')
    assert.deepEqual(JSON.parse((await waiting).text), {})
    await waitFor(() => daemon.exitCode !== null, 'clean daemon exit')
    assert.equal(daemon.exitCode, 0)
    assert.equal(existsSync(join(profile, 'sunshine-runtime.json')), false)
    console.log('PASS offline approval replay and clean shutdown with a live Claude hook')
  } finally {
    client?.close()
    if (daemon.exitCode === null && daemon.signalCode === null) {
      daemon.kill('SIGTERM')
      await delay(500)
      if (daemon.exitCode === null && daemon.signalCode === null) {
        daemon.kill('SIGKILL')
      }
    }
    rmSync(home, { recursive: true, force: true, maxRetries: 3 })
  }
}

await run()
