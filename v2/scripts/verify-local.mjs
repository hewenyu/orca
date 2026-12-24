import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket from 'ws'
import { pairMobile } from './live-mobile.mjs'
import { temporaryRuntime } from './live-daemon.mjs'
import { connectDesktop, verifySession } from './live-session.mjs'
import { terminalMultiplex } from '../desktop/terminal.ts'
import { TerminalStreamOpcode as Op } from '../../src/shared/terminal/stream/terminal-stream-protocol.ts'

const lan = process.argv.includes('--lan')
const host = await temporaryRuntime(lan)
const { home } = host
const repoPath = join(home, 'repo')
let client
let failureReason
function failure(error) {
  failureReason ??= error
}

async function until(condition, description) {
  const end = Date.now() + 30000
  while (!condition()) {
    if (failureReason) {
      throw failureReason
    }
    if (Date.now() > end) {
      throw new Error(`Timed out waiting for ${description}`)
    }
    await delay(50)
  }
}

async function run() {
  const { meta, endpoint, url, headers } = await host.start()
  const health = `${endpoint.replace('ws:', 'http:')}/local-health`
  assert.equal((await fetch(health)).status, 401)
  assert.equal((await (await fetch(health, { headers })).json()).pid, meta.pid)
  for (const [options, expected] of [
    [{}, 401],
    ...(process.platform === 'linux' ? [[{ headers, localAddress: '127.0.0.2' }, 403]] : []),
    [{ headers: { Authorization: 'Bearer invalid' } }, 401],
    [{ headers, origin: 'https://example.org' }, 403]
  ]) {
    const denied = new WebSocket(url, options)
    const [, response] = await once(denied, 'unexpected-response', {
      signal: AbortSignal.timeout(3000)
    })
    response.resume()
    assert.equal(response.statusCode, expected)
  }
  client = await connectDesktop(url, headers)
  assert.equal((await client.call('status.get')).pid, meta.pid)
  console.log('PASS health, handshake, origin, status')
  const { interfaces } = await client.call('pairing.listNetworkInterfaces')
  assert.ok(Array.isArray(interfaces))
  if (lan) {
    assert.ok(interfaces.length > 0, 'LAN interface required')
    const roster = []
    const stopDevices = client.subscribe('pairing.subscribe', {}, (v) => roster.push(v), failure)
    await until(() => roster.length, 'device subscription')
    const offer = await client.call('pairing.createOffer', {
      scope: 'mobile',
      address: interfaces[0].address
    })
    assert.ok(offer.available && offer.qr && offer.pairingUrl, 'mobile QR required')
    await until(() => roster.length > 1, 'offer event')
    const verifyRevoked = await pairMobile(offer)
    const beforeRevoke = roster.length
    const revoked = await client.call('pairing.revokeDevice', { deviceId: offer.deviceId })
    assert.equal(revoked.status, 'revoked')
    await until(() => roster.length > beforeRevoke, 'revocation event')
    await verifyRevoked()
    assert.equal((await client.call('status.get')).pid, meta.pid)
    await stopDevices()
    console.log('PASS LAN mobile QR creation, events and revocation')
  }
  assert.ok(Array.isArray((await client.call('pairing.listDevices')).devices))
  assert.equal((await client.call('developerPermissions.getStatus')).length, 2)
  assert.equal((await client.call('cli.getInstallStatus')).platform, process.platform)
  const bindings = await client.call('keybindings.ensureFile')
  assert.equal((await client.call('keybindings.reload')).path, bindings.path)
  await client.call('session.get')
  assert.ok(Array.isArray(await client.call('session.listHostIds')))
  assert.equal((await client.call('session.flush')).ok, true)
  assert.equal(await client.call('aiVault.getScanProgress', { scanKey: randomUUID() }), null)
  assert.deepEqual(
    await client.call('aiVault.listSubagentSessions', {
      agent: 'claude',
      parentFilePath: join(home, 'missing.jsonl')
    }),
    { sessions: [], issues: [] }
  )
  assert.equal(
    (
      await client.call('aiVault.getFirstUserPrompt', {
        agent: 'claude',
        filePath: join(home, 'missing.jsonl')
      })
    ).prompt,
    null
  )
  assert.equal((await client.call('aiVault.clearSearchIndex')).ok, true)
  console.log('PASS AI Vault scan state, transcript lookup and isolated search index cleanup')
  await assert.rejects(
    client.call('shell.openInExternalEditor', { path: home, ownerHostId: 'other' })
  )
  console.log(
    'PASS device list, interfaces, permissions, CLI, shortcuts, session, editor ownership'
  )
  await mkdir(repoPath)
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repoPath,
      env: { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
    })
  git('init', '-q')
  git(
    '-c',
    'user.name=Sunshine',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-qm',
    'Initial'
  )
  const catalog = []
  const stopCatalog = client.subscribe('catalog.subscribe', {}, (v) => catalog.push(v), failure)
  await until(() => catalog.some((v) => v.type === 'ready'), 'catalog registration')
  const { repo } = await client.call('repo.add', { path: repoPath })
  await until(() => catalog.some((v) => v.type === 'changed'), 'catalog change')
  await stopCatalog()
  await assert.rejects(client.call('personal.getRepoSnapshot', { repoPath: home }), /Unregistered/)
  const updates = []
  const unsubscribe = client.subscribe(
    'settings.subscribe',
    {},
    (value) => updates.push(value),
    failure
  )
  await until(() => updates.length, 'settings snapshot')
  const slots = [{ id: 'lead', role: 'leader', name: 'Test Lead', harness: 'codex' }]
  const { settings } = await client.call('settings.update', {
    personalAgentSlots: slots,
    nestedWorkerMaxDepth: 9,
    terminalScopeHistoryByWorktree: false
  })
  assert.equal(settings.nestedWorkerMaxDepth, 1)
  assert.equal(settings.terminalScopeHistoryByWorktree, false)
  await until(
    () => updates.some((u) => u.settings.personalAgentSlots?.[0]?.id === 'lead'),
    'slot update'
  )
  await unsubscribe()
  const states = []
  const stop = client.subscribe(
    'personal.subscribeRepoState',
    { repoPath },
    (v) => states.push(v),
    failure
  )
  await until(() => states.length, 'project state')
  await client.call('personal.setMode', { repoPath, mode: 'dev' })
  await until(() => states.some((v) => v.state.mode === 'dev'), 'mode change')
  await stop()
  console.log('PASS project isolation, agent slots, subscriptions')
  const { worktrees } = await client.call('worktree.list')
  const second = await connectDesktop(url, headers)
  try {
    await verifySession(client, second, repo.id, worktrees[0].id)
  } finally {
    second.close()
  }
  const { terminal } = await client.call('terminal.create', { worktree: `id:${worktrees[0].id}` })
  const events = []
  let output = ''
  const mux = terminalMultiplex(
    client,
    (v) => events.push(v),
    (frame) => {
      if (frame.opcode === Op.Error) {
        throw new Error(new TextDecoder().decode(frame.payload))
      }
      if (frame.opcode === Op.Output) {
        output += new TextDecoder().decode(frame.payload)
      }
    },
    failure,
    randomUUID()
  )
  await until(() => events.some((e) => e.type === 'ready'), 'multiplex')
  await mux.attach(1, terminal.handle)
  await until(() => events.some((e) => e.type === 'subscribed'), 'PTY subscribe')
  await mux.resize(1, 101, 37)
  if (process.platform !== 'win32') {
    await mux.input(1, 'stty size\r')
    await until(() => output.includes('37 101'), 'viewport resize')
  }
  const nonce = randomUUID()
  await mux.input(1, `printf 'SUN_%s\\n' '${nonce}'\r`)
  await until(() => output.includes(`SUN_${nonce}`), 'binary PTY round trip')
  if (process.platform === 'linux') {
    await mux.input(
      1,
      `export SUNSHINE_TEST_ID='${nonce}'; printf 'before:%s\n' "$SUNSHINE_TEST_ID"\r`
    )
    await until(() => output.includes(`before:${nonce}`), 'shell state')
  }
  await mux.detach(1)
  await mux.close()
  const ready = []
  const reopened = terminalMultiplex(
    client,
    (e) => ready.push(e),
    () => {},
    failure,
    randomUUID()
  )
  await until(() => ready.some((e) => e.type === 'ready'), 'second multiplex')
  await reopened.attach(2, terminal.handle)
  await until(() => ready.some((e) => e.type === 'subscribed'), 'PTY reattach')
  await reopened.close()
  assert.equal((await client.call('status.get')).pid, meta.pid)
  console.log('PASS binary PTY input/output, stream cancellation, connection reuse')
  if (process.platform === 'linux') {
    const oldPty = (await client.call('terminal.list', { includePreview: false })).terminals[0]
      .ptyId
    assert.ok(oldPty)
    client.close()
    await host.stop()
    const next = await host.start()
    client = await connectDesktop(next.url, next.headers)
    assert.notEqual((await client.call('status.get')).pid, meta.pid)
    const saved = await client.call('session.get')
    assert.equal(saved.activeRepoId, repo.id)
    assert.ok(saved.lastVisitedAtByWorktreeId[worktrees[0].id] > 0)
    const { terminals } = await client.call('terminal.list', {
      worktree: `id:${worktrees[0].id}`,
      includePreview: false,
      placeUnshownLiveTerminals: true,
      requireFreshPtyLiveness: true
    })
    const surviving = terminals.find((t) => t.ptyId === oldPty)
    assert.ok(surviving, 'missing persistent terminal')
    const post = []
    output = ''
    const restored = terminalMultiplex(
      client,
      (e) => post.push(e),
      (frame) => {
        if (frame.opcode === Op.Output) {
          output += new TextDecoder().decode(frame.payload)
        }
        if (frame.opcode === Op.Error) {
          failure(new Error('restored terminal error'))
        }
      },
      failure,
      randomUUID()
    )
    await until(() => post.some((e) => e.type === 'ready'), 'post-restart multiplex')
    await restored.attach(1, surviving.handle)
    await until(() => post.some((e) => e.type === 'subscribed'), 'post-restart subscribe')
    await restored.input(1, `printf 'after:%s\n' "$SUNSHINE_TEST_ID"\r`)
    await until(() => output.includes(`after:${nonce}`), 'shell continuity')
    await restored.close()
    console.log('PASS session persistence and live PTY after daemon restart')
  }
}

try {
  await run()
} finally {
  client?.close()
  await host.cleanup()
}
