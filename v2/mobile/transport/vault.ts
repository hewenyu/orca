import {
  decodeCanonicalBase64Bytes as decode,
  encodeBase64Bytes as encode
} from '../../shared/mobile-src/transport/encryption/base64-byte-codec'
import { record } from '../../desktop/shell/records'
import type { Host } from './pairing'
import { destination } from './address'
import { publicKey } from './handshake'

const version = 1
const additionalData = new TextEncoder().encode('Sunshine phone hosts v1')
export const maxHosts = 32

function bytes(raw: unknown, length?: number) {
  const value = typeof raw === 'string' && decode(raw)
  if (!value || !value.length || (length && value.length !== length)) {
    throw new Error('Invalid host store.')
  }
  return new Uint8Array(value)
}

function parseHosts(data: unknown): Host[] {
  if (!Array.isArray(data) || data.length > maxHosts) {
    throw new Error('Invalid host list.')
  }
  const keys = new Set<string>()
  return data.map((item: unknown) => {
    if (!record(item)) {
      throw new Error('Invalid computer.')
    }
    const { name, deviceId, deviceToken, endpoint, publicKeyB64 } = item
    if (
      typeof name !== 'string' ||
      !name ||
      name.length > 256 ||
      typeof deviceId !== 'string' ||
      !deviceId ||
      deviceId.length > 128 ||
      typeof deviceToken !== 'string' ||
      !/^[0-9a-f]{48}$/.test(deviceToken) ||
      typeof endpoint !== 'string' ||
      typeof publicKeyB64 !== 'string' ||
      keys.has(publicKeyB64)
    ) {
      throw new Error('Invalid computer.')
    }
    destination(endpoint)
    publicKey(publicKeyB64)
    keys.add(publicKeyB64)
    return { name, deviceId, deviceToken, endpoint, publicKeyB64 }
  })
}

export async function createVault(
  password: string,
  salt = crypto.getRandomValues(new Uint8Array(16))
) {
  if (password.length < 10 || password.length > 512) {
    throw new Error('Use 10–512 characters for your passphrase.')
  }
  const secret = new TextEncoder().encode(password)
  const material = await crypto.subtle
    .importKey('raw', secret, 'PBKDF2', false, ['deriveKey'])
    .finally(() => secret.fill(0))
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
  return {
    async seal(hosts: Host[]) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = new TextEncoder().encode(JSON.stringify(parseHosts(hosts)))
      const sealed = await crypto.subtle
        .encrypt({ name: 'AES-GCM', additionalData, iv }, key, data)
        .finally(() => data.fill(0))
      return JSON.stringify({
        version,
        salt: encode(salt),
        iv: encode(iv),
        data: encode(new Uint8Array(sealed))
      })
    },
    async open(iv: Uint8Array, data: Uint8Array) {
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', additionalData, iv: new Uint8Array(iv) },
        key,
        new Uint8Array(data)
      )
      const clear = new Uint8Array(plain)
      try {
        return parseHosts(JSON.parse(new TextDecoder().decode(clear)))
      } finally {
        clear.fill(0)
      }
    }
  }
}

export type Vault = Awaited<ReturnType<typeof createVault>>

export async function unlock(saved: string, password: string) {
  try {
    const raw: unknown = JSON.parse(saved)
    if (!record(raw) || raw.version !== version) {
      throw new Error('Invalid store.')
    }
    const vault = await createVault(password, bytes(raw.salt, 16))
    const hosts = await vault.open(bytes(raw.iv, 12), bytes(raw.data))
    return { hosts, vault }
  } catch {
    throw new Error('Could not unlock. Check your passphrase.')
  }
}
