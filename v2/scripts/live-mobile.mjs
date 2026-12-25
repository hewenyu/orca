import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decodePairingOffer } from '../../src/shared/remote-runtime/pairing/pairing.ts'
import { pairedRuntimeConnectionFromOffer } from '../../src/shared/remote-runtime/pairing/paired-runtime-connection.ts'
import { sendRemoteRuntimeRequestOnSocket } from '../../src/shared/remote-runtime/requests/remote-runtime-request-socket.ts'
import { EXCHANGE_PAIRING_TICKET_METHOD } from '../../src/shared/remote-runtime/pairing/ticket-exchange-capability.ts'

export async function pairMobile(offer) {
  const invite = decodePairingOffer(offer.pairingUrl)
  assert.equal(invite.scope, 'mobile')
  assert.equal(invite.endpoint, offer.endpoint)
  async function call(credential, method, params = {}) {
    return sendRemoteRuntimeRequestOnSocket(
      pairedRuntimeConnectionFromOffer(credential),
      method,
      params,
      8000
    )
  }
  const first = await call(invite, 'status.get')
  assert.ok(first.ok, `Encrypted mobile handshake failed: ${first.error?.code}`)
  const paired = { ...invite, deviceToken: randomBytes(24).toString('hex') }
  const exchanged = await call(invite, EXCHANGE_PAIRING_TICKET_METHOD, {
    deviceToken: paired.deviceToken
  })
  assert.ok(
    exchanged.ok && exchanged.result.deviceId === offer.deviceId,
    `Pairing ticket exchange failed: ${exchanged.error?.code}`
  )
  const status = await call(paired, 'status.get')
  assert.ok(
    status.ok && status.result.runtimeId === first.result.runtimeId,
    'Phone failed to reconnect'
  )
  for (const method of [
    'session.get',
    'pairing.listNetworkInterfaces',
    'keybindings.get',
    'cli.localAgentPaths',
    'agentStatus.getSnapshot'
  ]) {
    const denied = await call(paired, method)
    assert.equal(denied.ok, false, `Phone should not reach desktop ${method}`)
  }
  for (const [method, params] of [
    ['pairing.setMobileAccess', { address: null }],
    ['shell.terminalTypography', { source: 'kitty' }]
  ]) {
    const result = await call(paired, method, params)
    assert.ok(
      !result.ok && ['forbidden', 'method_not_found', 'unauthorized'].includes(result.error?.code),
      `Phone must not manage desktop settings: ${String(method)} (${String(result.error?.code)})`
    )
  }
  const direct = await call(paired, 'pairing.getDirectEndpoints')
  assert.ok(
    direct.ok && direct.result.endpoints.includes(offer.endpoint),
    'Phone must be able to rediscover the paired endpoint'
  )
  const snapshot = await call(paired, 'settings.get')
  if (snapshot.ok) {
    const settings = snapshot.result.settings
    for (const key of [
      'desktopExperiments',
      'desktopSourceControl',
      'desktopShell',
      'nativeChatInlineVisuals',
      'nativeChatPromptSuggestions',
      'terminalDefaultShell',
      'terminalDefaultShellArgs',
      'personalAgentSlots',
      'chatNaming'
    ]) {
      assert.ok(!Object.hasOwn(settings, key), `Desktop ${key} exposed to phone`)
    }
  }
  const hibernate = await call(paired, 'agentStatus.hibernate', {
    worktreeId: 'example',
    paneKey: 'example',
    ptyId: 'example',
    receivedAt: 1,
    sessionId: 'example'
  })
  assert.equal(hibernate.ok, false, 'Phone must not hibernate desktop terminals')
  const reviewed = await call(paired, 'workspaceCleanup.removeReviewed', {
    worktreeId: 'example',
    instanceId: 'example',
    branch: 'example',
    path: 'example',
    fingerprint: 'example'
  })
  assert.equal(reviewed.ok, false, 'Phone must not use desktop manual cleanup')
  const helpers = await call(paired, 'experimental.bunAot', { action: 'status' })
  assert.equal(helpers.ok, false, 'Phone must not manage desktop helper binaries')
  const suggested = await call(paired, 'settings.update', { nativeChatPromptSuggestions: true })
  assert.equal(suggested.ok, false, 'Phone must not opt the owner into extra model requests')
  const visuals = await call(paired, 'settings.update', { nativeChatInlineVisuals: true })
  assert.equal(visuals.ok, false, 'Phone must not change local visual tools')
  const shell = await call(paired, 'settings.update', {
    desktopShell: { path: '/bin/sh', args: null }
  })
  assert.equal(shell.ok, false, 'Phone must not change the desktop shell')
  const experiments = await call(paired, 'settings.update', {
    desktopExperiments: { agentHibernation: true }
  })
  assert.equal(experiments.ok, false, 'Phone must not enable idle terminal hibernation')
  const update = await call(paired, 'settings.update', {
    desktopSourceControl: { ai: { enabled: false } }
  })
  assert.equal(update.ok, false, 'Phone must not change desktop source control action recipes')
  console.log('PASS mobile E2EE pairing, phone reconnect and desktop-only RPC isolation')
  return async () => {
    let code
    try {
      const result = await call(paired, 'status.get')
      code = result.error?.code
    } catch (error) {
      code = error?.code
    }
    assert.equal(code, 'unauthorized', 'Revoked phone must fail authentication')
  }
}
