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
