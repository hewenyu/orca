import './native-random'
import { destination } from './address'
import nacl from 'tweetnacl'
import { connect } from 'websocket'
import {
  decodeBase64Bytes,
  decodeCanonicalBase64Bytes,
  encodeBase64Bytes
} from '../../../mobile/src/transport/encryption/base64-byte-codec'
import { createPairedE2EEClientHandshake } from '../../../src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake'
import { derivePairedE2EEV2KeySchedule } from '../../../src/shared/remote-runtime/e2ee/paired-e2ee-v2-key-schedule'
import type { PairedE2EEPrimitives } from '../../../src/shared/remote-runtime/e2ee/paired-e2ee-primitives'
import { AGENT_SESSION_CURRENT_REQUESTS_CLIENT_CAPABILITY } from '../../../src/shared/agent-session/requests/agent-session-current-requests-capability'
import {
  STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  CLAUDE_STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  AGENT_SESSION_TURN_ITEM_CAPABILITY,
  AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY
} from '../../../src/shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { RuntimeRpcClient, type RuntimeSocket } from '../../desktop/runtime'

export type Peer = {
  endpoint: string
  publicKeyB64: string
  deviceToken: string
  pairedDeviceId?: string
}
const clientCapabilities = [
  STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  CLAUDE_STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
  AGENT_SESSION_TURN_ITEM_CAPABILITY,
  AGENT_SESSION_BOUNDARY_RUNTIME_CAPABILITY,
  AGENT_SESSION_CURRENT_REQUESTS_CLIENT_CAPABILITY
]

function refuseLegacy(): never {
  throw new Error('This phone requires E2EE v2.')
}

export function publicKey(value: string) {
  const key = decodeCanonicalBase64Bytes(value)
  if (!key || key.length !== nacl.box.publicKeyLength) {
    throw new Error('Invalid host key.')
  }
  return key
}

const primitives: PairedE2EEPrimitives = {
  generateKeyPair: () => nacl.box.keyPair(),
  randomBytes: (length) => nacl.randomBytes(length),
  deriveSharedKey: (secret, peer) => nacl.box.before(peer, secret),
  encodeBase64: encodeBase64Bytes,
  decodeBase64: decodeBase64Bytes,
  decodeCanonicalBase64: decodeCanonicalBase64Bytes,
  publicKeyFromBase64: publicKey,
  publicKeyToBase64: encodeBase64Bytes,
  sealLegacyText: refuseLegacy,
  openLegacyText: refuseLegacy,
  sealLegacyBinary: refuseLegacy,
  openLegacyBinary: refuseLegacy,
  deriveV2KeySchedule: derivePairedE2EEV2KeySchedule
}

export class PairingDenied extends Error {}

async function authenticate(socket: RuntimeSocket, peer: Peer): Promise<RuntimeSocket> {
  const handshake = createPairedE2EEClientHandshake({
    primitives,
    transport: 'direct',
    hostPublicKeyB64: peer.publicKeyB64,
    framing: 'v2',
    v2TokenCapabilities: true
  })
  await socket.write(handshake.helloText())
  const reply = await socket.read()
  if (
    typeof reply !== 'string' ||
    reply.length > 8192 ||
    handshake.acceptReadyText(reply) !== 'accepted'
  ) {
    throw new PairingDenied('Could not verify this desktop. Scan a fresh code.')
  }
  const { channel } = handshake
  await socket.write(
    await handshake.sealAuth(
      { kind: 'token', deviceToken: peer.deviceToken },
      { clientCapabilities }
    )
  )
  async function read() {
    const frame = await socket.read()
    if (frame === null) {
      return null
    }
    const value = typeof frame === 'string' ? channel.openText(frame) : channel.openBinary(frame)
    if (value === null) {
      throw new PairingDenied('The encrypted connection could not be verified.')
    }
    return value
  }
  const auth = await read()
  if (typeof auth !== 'string' || handshake.classifyAuthReply(auth).kind !== 'authenticated') {
    throw new PairingDenied('Access denied. Pair this phone again.')
  }
  return {
    read,
    write: (data) =>
      socket.write(typeof data === 'string' ? channel.sealText(data) : channel.sealBinary(data)),
    close: () => socket.close()
  }
}

export async function connectPhone(peer: Peer) {
  destination(peer.endpoint)
  publicKey(peer.publicKeyB64)
  let socket: RuntimeSocket | undefined
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      expired = true
      reject(new Error('Connection timed out. Check Wi-Fi or Tailscale.'))
    }, 12000)
  })
  async function open() {
    socket = await connect(peer.endpoint)
    if (expired) {
      await socket.close()
      throw new Error('Connection timed out.')
    }
    return authenticate(socket, peer)
  }
  try {
    return new RuntimeRpcClient(await Promise.race([timeout, open()]))
  } catch (error) {
    void socket?.close().catch(() => {})
    if (error instanceof PairingDenied || expired) {
      throw error
    }
    throw new Error('Cannot reach this desktop. Check Wi-Fi or Tailscale.')
  } finally {
    clearTimeout(timer)
  }
}
