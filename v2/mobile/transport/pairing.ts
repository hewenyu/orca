import { parsePairingCodeDetailed } from '../../../src/shared/remote-runtime/pairing/pairing'
import { destination } from './address'
import { record } from '../../desktop/shell/records'
import { EXCHANGE_PAIRING_TICKET_METHOD } from '../../../src/shared/remote-runtime/pairing/ticket-exchange-capability'
import { connectPhone, publicKey, type Peer } from './handshake'
import type { RuntimeRpcClient } from '../../desktop/runtime'

export type Host = Peer & { deviceId: string; name: string }
export function invitation(input: string): Peer {
  const parsed = parsePairingCodeDetailed(input)
  if (!parsed.ok || parsed.offer.scope !== 'mobile') {
    throw new Error('Use a mobile pairing code from Settings → Mobile.')
  }
  const { endpoint, publicKeyB64, deviceToken, pairedDeviceId } = parsed.offer
  destination(endpoint)
  publicKey(publicKeyB64)
  return { endpoint, publicKeyB64, deviceToken, pairedDeviceId }
}
export async function identity(client: RuntimeRpcClient) {
  const info = await client.call('status.get', {}, 12000)
  if (!record(info) || typeof info.runtimeId !== 'string' || !info.runtimeId) {
    throw new Error('Unrecognized host response.')
  }
  return {
    runtimeId: info.runtimeId,
    registered: typeof info.pairedDeviceId === 'string' ? info.pairedDeviceId : undefined,
    name: typeof info.machineName === 'string' ? info.machineName.trim().slice(0, 256) : '',
    platform: typeof info.hostPlatform === 'string' ? info.hostPlatform : '',
    version: typeof info.appVersion === 'string' ? info.appVersion : '',
    capabilities: new Set(
      Array.isArray(info.capabilities)
        ? info.capabilities.filter((s: unknown): s is string => typeof s === 'string')
        : []
    ),
    protocol: Number(info.protocolVersion) || 0
  }
}
export async function pair(peer: Peer) {
  const name = destination(peer.endpoint)
  const ticket = await connectPhone(peer)
  try {
    const status = await identity(ticket)
    if (status.registered && peer.pairedDeviceId && status.registered !== peer.pairedDeviceId) {
      throw new Error('Device registration changed. Scan a fresh code.')
    }
    const deviceToken = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
      byte.toString(16).padStart(2, '0')
    ).join('')
    const result = await ticket.call(EXCHANGE_PAIRING_TICKET_METHOD, { deviceToken })
    if (
      !result ||
      typeof result !== 'object' ||
      !('deviceId' in result) ||
      typeof result.deviceId !== 'string' ||
      !result.deviceId
    ) {
      throw new Error('The desktop did not register this phone.')
    }
    if (peer.pairedDeviceId && peer.pairedDeviceId !== result.deviceId) {
      throw new Error('Device registration changed. Scan a fresh code.')
    }
    const host: Host = {
      endpoint: peer.endpoint,
      publicKeyB64: peer.publicKeyB64,
      deviceToken,
      deviceId: result.deviceId,
      name: status.name || name
    }
    const client = await connectPhone(host)
    try {
      if ((await identity(client)).runtimeId !== status.runtimeId) {
        throw new Error('The desktop changed during pairing.')
      }
      return { host, client }
    } catch (error) {
      client.close()
      throw error
    }
  } finally {
    ticket.close()
  }
}
