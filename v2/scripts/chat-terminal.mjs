import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  PROGRAM_STATUS_QUERY_REPLY,
  parseProgramStatusBody
} from '../shared/program-status/protocol.ts'
import { eventually } from './chat-fixture.mjs'

export async function verifyColdTerminals(app) {
  const clients = await Promise.all(Array.from({ length: 4 }, () => app.connect()))
  try {
    const sessions = await Promise.all(
      clients.map(
        async (client) =>
          (await client.call('terminal.create', { worktree: app.worktree })).terminal
      )
    )
    assert.equal(new Set(sessions.map((t) => t.handle)).size, clients.length)
    const inventory = (await app.call('terminal.list', { worktree: app.worktree })).terminals
    for (const t of sessions) {
      assert.ok(
        inventory.some((item) => item.handle === t.handle && item.incarnationId === t.incarnationId)
      )
    }
    await assert.rejects(
      app.call('terminal.create', { worktree: app.worktree, ptyId: sessions[0].handle }),
      /already in use/
    )
    await Promise.all(
      sessions.map(async (t, i) => {
        const terminal = t.handle
        const receipt = await clients[i].call('terminal.send', {
          terminal,
          text: `printf 'PTY-%s\\n' ${i}`,
          enter: true
        })
        assert.equal(receipt.send.accepted, true)
        await eventually(
          async () =>
            (
              await clients[i].call('terminal.read', { terminal, screen: true })
            ).terminal.tail.includes(`PTY-${i}`),
          'matching PTY output'
        )
        assert.equal((await clients[i].call('terminal.stop', { terminal })).stopped, 1)
      })
    )
    console.log(
      'PASS concurrent cold terminal connections, distinct input and output, duplicate handle refusal and shutdown'
    )
  } finally {
    clients.forEach((client) => client.close())
  }
}

async function verifyPromptReplay(app, invoke) {
  const { terminal } = await app.call('terminal.create', { worktree: app.worktree })
  const handle = terminal.handle
  const args = ['send', '--terminal', handle, '--text', 'echo once >> receipt-count', '--enter']
  try {
    const prompt = invoke('terminal', args, 0).send.prompt
    assert.equal(prompt.processIncarnation, terminal.incarnationId)
    assert.equal(prompt.observation, 'unsupported')
    assert.deepEqual(prompt.stages, ['input_accepted'])
    assert.ok(prompt.requestId)
    const retry = ['--retry-request', prompt.requestId]
    assert.deepEqual(invoke('terminal', [...args, ...retry], 0).send.prompt, prompt)
    assert.equal(
      invoke('terminal', [...args, '--retry-request', randomUUID()], 1).code,
      'terminal_prompt_not_found'
    )
    assert.equal(invoke('terminal', [...args, '--wait-submit', '3601'], 1).code, 'invalid_argument')
    assert.equal(invoke('terminal', [...args, '--interrupt', ...retry], 1).code, 'invalid_argument')
    const input = { terminal: handle, text: args[4], enter: true, retryRequestId: prompt.requestId }
    await assert.rejects(
      app.call('terminal.send', { ...input, text: `${args[4]} ` }),
      /matching prompt/
    )
    await assert.rejects(
      app.call('terminal.send', { ...input, expectedIncarnationId: randomUUID() }),
      /matching prompt/
    )
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        const replay = await app.call('terminal.send', { ...input, waitSubmitMs: 100 })
        assert.deepEqual(replay.send.prompt, prompt)
      })
    )
    await app.call('terminal.send', {
      terminal: handle,
      text: 'echo end >> receipt-count',
      enter: true
    })
    const file = join(app.cwd, 'receipt-count')
    await eventually(
      async () => (await readFile(file, 'utf8').catch(() => '')).endsWith('end\n'),
      'shell input barrier'
    )
    assert.equal(await readFile(file, 'utf8'), 'once\nend\n')
    console.log(
      'PASS terminal replay never writes again, mismatched IDs and invalid waits leave shell input unchanged'
    )
  } finally {
    await app.call('terminal.stop', { terminal: handle })
  }
}

export async function verifyTerminalWire(app, invoke) {
  await verifyPromptReplay(app, invoke)
  const tabId = randomUUID()
  const leafId = randomUUID()
  const key = `${tabId}:${leafId}`
  const report = `state=blocked:kind=question:app=claude-code:progress=28:msg=${Buffer.from(
    '等待回答'
  ).toString('base64')}`
  const parsed = parseProgramStatusBody(report).report
  const osc = (body) => `\x1b]7501;${body}\x1b\\`
  const initial = osc('state=idle:app=codex') + osc(report)
  const completed = osc('state=done:app=claude-code')
  const sample = [
    'process.stdin.setRawMode(true)',
    'process.stdin.setEncoding("utf8")',
    'let buffer = ""',
    'const output = text => process.stdout.write(text)',
    `const reply = ${JSON.stringify(PROGRAM_STATUS_QUERY_REPLY)}`,
    'process.stdin.on("data", text => {',
    '  buffer += text',
    '  if (buffer === reply) {',
    `    output(${JSON.stringify(initial)})`,
    '    buffer = ""',
    '  } else if (buffer === "你好✓\\r") {',
    `    output(${JSON.stringify(osc('state=working:app=claude-code'))})`,
    '    output("LINE_ONE\\r\\nLINE_TWO\\r\\npartial")',
    `    output(${JSON.stringify(completed)})`,
    '    buffer = ""',
    '  } else if (buffer === "quiet\\r") {',
    '    buffer = ""',
    '  } else if (buffer === "\\x03") {',
    '    output(" ✓\\r\\n")',
    `    output(${JSON.stringify(osc('state=clear'))})`,
    '    buffer = ""',
    '  }',
    '})',
    `output(${JSON.stringify(osc('?'))})`
  ]
  await writeFile(join(app.cwd, 'pty.cjs'), sample.join('\n'))
  const client = await app.connect()
  const events = []
  let error
  const stop = client.subscribe(
    'agentStatus.subscribe',
    {},
    (e) => {
      const row = e.rows.find((r) => r.paneKey === key)
      if (row) {
        events.push(row)
      }
    },
    (e) => {
      error = e
    }
  )
  await assert.rejects(
    app.call('settings.update', { desktopShell: { path: app.cwd, args: null } }),
    /executable shell/i
  )
  const shell = (await app.call('settings.get')).settings.desktopShell
  await app.call('settings.update', { desktopShell: { path: '/bin/sh', args: null } })
  const { terminal } = await app.call('terminal.create', {
    tabId,
    leafId,
    worktree: app.worktree,
    command: 'node pty.cjs',
    startupCommandDelivery: 'shell-ready'
  })
  await app.call('settings.update', { desktopShell: { path: shell.path, args: shell.args } })
  const h = terminal.handle
  const current = async (a) =>
    (await a.call('agentStatus.getSnapshot')).find((r) => r.paneKey === key)
  const params = { terminal: h, expectedIncarnationId: terminal.incarnationId }
  try {
    assert.equal(terminal.paneKey, key)
    const waiting = await eventually(() => {
      if (error) {
        throw error
      }
      return events.find((r) => r.state === 'waiting')
    }, 'background PTY response to OSC 7501 query')
    assert.equal(events[0].agentType, 'codex')
    assert.equal(events[0].sessionBoundary, true)
    assert.equal(events[0].mainAgent.outcome, undefined)
    assert.equal(waiting.terminalHandle, h)
    assert.equal(waiting.tabId, tabId)
    assert.equal(waiting.worktreeId, app.worktree.slice(3))
    assert.equal(waiting.agentType, 'claude')
    assert.equal(waiting.programStatus.kind, parsed.kind)
    assert.equal(waiting.programStatus.message, parsed.msg)
    assert.equal(waiting.programStatus.progress, parsed.progress)
    assert.deepEqual(await current(app), waiting)
    const tabs = await app.call('session.tabs.list', { worktree: app.worktree })
    assert.equal(tabs.tabs.find((t) => t.parentTabId === tabId && t.leafId === leafId)?.terminal, h)
    const target = {
      paneKey: key,
      worktreeId: waiting.worktreeId,
      sessionId: randomUUID(),
      ptyId: h,
      receivedAt: waiting.receivedAt
    }
    assert.equal((await app.call('agentStatus.hibernate', target)).hibernated, false)
    await app.call('settings.update', {
      desktopExperiments: { agentHibernation: true, idleMinutes: 1 }
    })
    assert.equal((await app.call('agentStatus.hibernate', target)).hibernated, false)
    assert.deepEqual(await current(app), waiting)
    const stale = await app.call('terminal.send', {
      ...params,
      expectedIncarnationId: randomUUID(),
      text: 'wrong'
    })
    assert.equal(stale.send.accepted, false)
    const guarded = await app.call('terminal.send', {
      ...params,
      requireAgentStatus: 'sendable',
      text: 'wrong',
      enter: true
    })
    assert.equal(guarded.send.refusedReason, 'permission')
    const before = (await app.call('terminal.read', params)).terminal.latestCursor
    const message = '你好✓'
    const promptArgs = ['send', '--terminal', h, '--text', message, '--enter']
    const receipt = invoke('terminal', [...promptArgs, '--wait-submit', '2'], 0)
    assert.deepEqual(receipt.send.prompt.stages, ['input_accepted', 'turn_started'])
    assert.equal(receipt.send.prompt.processIncarnation, terminal.incarnationId)
    assert.equal(receipt.send.prompt.provider, 'claude')
    assert.equal(receipt.send.prompt.observation, 'supported')
    assert.equal(receipt.send.bytesWritten, Buffer.byteLength(message) + 1)
    assert.equal(receipt.send.writeSettlement.outcome, 'accepted')
    await eventually(() => events.some((r) => r.mainAgent.outcome === 'success'), 'PTY completion')
    const screen = invoke('terminal', ['read', '--terminal', h, '--screen'], 0).terminal
    assert.equal(screen.source, 'screen')
    assert.match(screen.tail.join('\n'), /LINE_TWO/)
    await assert.rejects(
      app.call('terminal.read', { ...params, cursor: 0, screen: true }),
      /cursor/i
    )
    const first = (await app.call('terminal.read', { ...params, cursor: Number(before), limit: 1 }))
      .terminal
    assert.equal(first.source, 'stream')
    assert.deepEqual(first.tail, ['LINE_ONE'])
    const second = (
      await app.call('terminal.read', { ...params, cursor: Number(first.nextCursor) })
    ).terminal
    assert.deepEqual(second.tail, ['LINE_TWO'])
    console.log(
      'PASS OSC 7501 probe, ordered PTY events, guards, CLI UTF-8 input, Enter, stream cursors and screen'
    )
    const start = performance.now()
    const silent = await app.call('terminal.send', {
      ...params,
      text: 'quiet',
      enter: true,
      waitSubmitMs: 150
    })
    assert.ok(performance.now() - start >= 120)
    assert.deepEqual(silent.send.prompt.stages, ['input_accepted'])
    assert.equal(silent.send.prompt.observation, 'supported')
    return async (resumed) => {
      const replay = invoke(
        'terminal',
        [...promptArgs, '--retry-request', receipt.send.prompt.requestId],
        0
      )
      assert.deepEqual(replay.send.prompt, receipt.send.prompt)
      console.log(
        'PASS terminal submit observation, timeout without resending and receipt replay across restart'
      )
      const row = await current(resumed)
      assert.equal(row?.mainAgent.outcome, 'success')
      assert.equal(row.terminalHandle, h)
      assert.equal(row.incarnationId, terminal.incarnationId)
      const sent = await resumed.call('terminal.send', { ...params, interrupt: true })
      assert.equal(sent.send.bytesWritten, 1)
      await eventually(async () => !(await current(resumed)), 'clear after daemon restart')
      const after = (
        await resumed.call('terminal.read', { ...params, cursor: Number(second.nextCursor) })
      ).terminal
      assert.deepEqual(after.tail, ['partial ✓'])
      assert.equal((await resumed.call('terminal.stop', params)).stopped, 1)
      console.log(
        'PASS live PTY survives restart with activity, partial line and cursors, interrupt clears status'
      )
    }
  } finally {
    await stop()
    client.close()
  }
}
