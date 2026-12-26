import { testEnvironment } from './live-daemon.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, readFile, readlink, realpath, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function verifyHost(client, home, until, failure) {
  for (let index = 0; index < 3; index++) {
    let subscribed = false
    const stop = client.subscribe(
      'notifications.subscribe',
      {},
      (event) => {
        if (event.type === 'ready') {
          subscribed = true
        }
      },
      failure
    )
    await until(() => subscribed, 'desktop notification stream')
    await stop()
  }
  const status = await client.call('status.get')
  assert.ok(status.pid)
  assert.ok(!status.capabilities.includes('pairing.paired-desktop-mobile-offers.v1'))
  for (const [name, params] of [
    ['createMobileOffer', { connectionMode: 'local-only' }],
    ['listMobile', {}],
    ['revokeMobile', { deviceId: 'nonexistent' }]
  ]) {
    await assert.rejects(client.call(`pairing.pairedDesktop.${String(name)}`, params), {
      code: 'phase1_surface_disabled'
    })
  }
  console.log('PASS disabled remote desktop pairing stays unadvertised and unavailable')
  console.log('PASS repeated desktop notification cancellation')

  assert.ok(Array.isArray((await client.call('pairing.listDevices')).devices))
  assert.equal((await client.call('developerPermissions.getStatus')).length, 2)
  const previous = (await client.call('settings.get')).settings.floatingTerminalEnabled
  assert.equal(typeof previous, 'boolean')
  await client.call('settings.update', { floatingTerminalEnabled: !previous })
  assert.equal((await client.call('status.get')).floatingWorkspaceEnabled, !previous)
  await client.call('settings.update', { floatingTerminalEnabled: previous })
  const localAgents = await client.call('cli.localAgentPaths')
  assert.deepEqual(Object.keys(localAgents).sort(), ['antigravity', 'claude', 'codex'])
  for (const item of Object.values(localAgents)) {
    assert.ok(['missing', 'unknown', 'found'].includes(item.state))
    if (item.state === 'found') {
      assert.ok(item.executablePath)
    }
  }
  const cli = await client.call('cli.getInstallStatus')
  assert.equal(cli.platform, process.platform)
  if (process.platform === 'linux') {
    assert.equal(cli.commandPath, join(home, '.local', 'bin', cli.commandName))
    assert.equal(cli.state, 'not_installed')
    const installed = await client.call('cli.install')
    assert.equal(installed.state, 'installed')
    assert.equal(await realpath(installed.commandPath), await realpath(installed.launcherPath))
    const before = await lstat(installed.commandPath)
    assert.ok(before.isSymbolicLink())
    assert.equal((await client.call('cli.install')).state, 'installed')
    assert.equal((await lstat(installed.commandPath)).ino, before.ino)
    execFileSync(installed.commandPath, ['--help'], {
      env: testEnvironment(home),
      timeout: 10000
    })
    assert.equal((await client.call('cli.remove')).state, 'not_installed')
    const path = installed.commandPath
    await writeFile(path, 'existing tool', { flag: 'wx', mode: 0o700 })
    for (const method of ['cli.getInstallStatus', 'cli.install', 'cli.remove', 'cli.uninstall']) {
      const result = await client.call(method)
      assert.equal(result.state, 'conflict')
      assert.ok(result.detail)
      assert.equal(await readFile(path, 'utf8'), 'existing tool')
    }
    await unlink(path)
    await symlink('absent-tool', path)
    assert.equal((await client.call('cli.install')).state, 'conflict')
    assert.equal((await client.call('cli.remove')).state, 'conflict')
    assert.equal(await readlink(path), 'absent-tool')
    await unlink(path)
    console.log(
      'PASS Linux CLI installation, invocation, removal and conflicting commands in isolated HOME'
    )
  }
  const snapshots = []
  const stopBindings = client.subscribe(
    'keybindings.subscribe',
    {},
    (value) => snapshots.push(value),
    failure
  )
  await until(() => snapshots.length, 'keybindings snapshot')
  const bindings = await client.call('keybindings.ensureFile')
  const action = { actionId: 'terminal.clear', bindings: ['Mod+Shift+K'] }
  const changed = await client.call('keybindings.setAction', action)
  await until(() => snapshots.some((v) => v.generation === changed.generation), 'keybindings push')
  assert.deepEqual(
    (await client.call('keybindings.get')).overrides[action.actionId],
    action.bindings
  )
  await client.call('keybindings.setAction', { ...action, bindings: null })
  await stopBindings()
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
  const progress = []
  const stopScan = client.subscribe(
    'aiVault.subscribeScanProgress',
    {},
    (v) => progress.push(v),
    failure
  )
  await until(() => progress.some((v) => v.type === 'ready'), 'vault scan feed')
  const request = new AbortController()
  const inflight = client.call('aiVault.listSessions', { force: true }, 30000, request.signal)
  request.abort(new Error('Stop scan'))
  await assert.rejects(inflight, /Stop scan/)
  const list = await client.call('aiVault.listSessions', { force: true, limit: 25 })
  assert.ok(Array.isArray(list.sessions))
  await until(() => progress.some((v) => v.progress?.stage === 'finished'), 'scan completion')
  const last = progress.findLast((v) => v.progress?.stage === 'finished')
  assert.equal(
    (await client.call('aiVault.getScanProgress', { scanKey: last.scanKey })).scanId,
    last.progress.scanId
  )
  await stopScan()
  assert.equal((await client.call('aiVault.clearSearchIndex')).ok, true)
  console.log('PASS AI Vault scan state, transcript lookup and isolated search index cleanup')
  await assert.rejects(
    client.call('shell.openInExternalEditor', { path: home, ownerHostId: 'other' })
  )
  console.log(
    'PASS device list, interfaces, permissions, CLI, shortcuts, session, editor ownership'
  )
}

export async function verifyProject(client, home, repoPath, until, failure) {
  await assert.rejects(client.call('personal.getRepoSnapshot', { repoPath: home }), /Unregistered/)
  const updates = []
  const unsubscribe = client.subscribe(
    'settings.subscribe',
    {},
    (value) => updates.push(value),
    failure
  )
  await until(() => updates.length, 'settings snapshot')
  const slots = [
    { id: 'lead', role: 'leader', name: 'Test Lead', harness: 'codex' },
    { id: 'work', role: 'worker', name: 'Worker', harness: 'claude' }
  ]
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
  const call = (name, args = {}) => client.call(`personal.${name}`, { repoPath, ...args })
  assert.equal((await call('getRepoSnapshot')).hasProjectOverride, false)
  const initial = await call('initRepoConfig')
  assert.equal(initial.config.revision, 1)
  const local = [
    { id: 'project-lead', role: 'leader', name: 'Project Lead', harness: 'codex' },
    { id: 'reviewer', role: 'worker', name: 'Reviewer', harness: 'claude' }
  ]
  const configured = await call('saveRepoSlots', { slots: local })
  assert.equal(configured.effectiveRoster.leader.id, 'project-lead')
  assert.equal((await call('getEffectiveRoster')).source, 'project')
  assert.equal((await call('startDevRun', { runId: 'live' })).state.activeDevRun.runId, 'live')
  const dispatched = await call('recordBatonDispatched', { dispatchId: 'audit' })
  assert.deepEqual(dispatched.state.activeDevRun.inFlightWorkerDispatchIds, ['audit'])
  const edited = await call('saveRepoConfig', { draft: { slots: local, workflow: [] } })
  assert.ok(edited.config.revision > configured.config.revision)
  assert.equal(edited.state.activeDevRun.appliedRevision, configured.config.revision)
  assert.equal((await call('finishDevRun')).state.activeDevRun, null)
  assert.equal((await call('resetRepoConfig')).hasProjectOverride, false)
  assert.equal((await call('getEffectiveRoster')).leader.id, 'lead')
  await stop()
  assert.ok(Array.isArray(await client.call('agentStatus.getSnapshot')))
  assert.equal(await client.call('agentStatus.getAuthority', { paneKey: 'no-such-pane' }), null)
  console.log('PASS project isolation, all 10 personal methods, active run, agent slots and push')
}
