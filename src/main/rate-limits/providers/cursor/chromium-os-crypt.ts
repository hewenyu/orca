import { createDecipheriv } from 'node:crypto'

export type EncryptionKeyResult =
  | {
      mode: 'aes-128-cbc'
      keysByVersion: Partial<Record<'v10' | 'v11', Buffer>>
      hostVerifiedKeysByVersion?: Partial<Record<'v10' | 'v11', Buffer>>
      portalKeys?: readonly Buffer[]
    }
  | { mode: 'aes-256-gcm'; key: Buffer }

const CBC_IV = Buffer.alloc(16, ' ')
const preferredPortalKeyIndex = new WeakMap<readonly Buffer[], number>()

export function cookieEncryptionVersion(encryptedBuffer: Buffer): string | null {
  if (encryptedBuffer.length < 3) {
    return null
  }
  const version = encryptedBuffer.subarray(0, 3).toString('utf-8')
  return /^v\d\d$/.test(version) ? version : null
}

export function decryptChromiumEncryptedValue(
  encryptedBuffer: Buffer,
  keyResult: EncryptionKeyResult,
  verifyPlaintext?: (plaintext: Buffer) => boolean
): Buffer | null {
  if (!encryptedBuffer || encryptedBuffer.length === 0) {
    return null
  }
  const version = encryptedBuffer.subarray(0, 3).toString('utf-8')
  if (!/^v\d\d$/.test(version)) {
    return null
  }

  if (keyResult.mode === 'aes-256-gcm') {
    return decryptAes256Gcm(encryptedBuffer.subarray(3), keyResult.key)
  }

  if (version === 'v12') {
    const portalKeys = keyResult.portalKeys
    if (!portalKeys?.length) {
      return null
    }
    const payload = encryptedBuffer.subarray(3)
    const preferred = preferredPortalKeyIndex.get(portalKeys) ?? 0
    const first = decryptAes256Gcm(payload, portalKeys[preferred])
    if (first) {
      return first
    }
    for (let index = 0; index < portalKeys.length; index++) {
      if (index === preferred) {
        continue
      }
      const plaintext = decryptAes256Gcm(payload, portalKeys[index])
      if (plaintext) {
        preferredPortalKeyIndex.set(portalKeys, index)
        return plaintext
      }
    }
    return null
  }
  if (version !== 'v10' && version !== 'v11') {
    return null
  }

  const ciphertext = encryptedBuffer.subarray(3)
  if (!ciphertext.length) {
    return null
  }
  const key = keyResult.keysByVersion[version]
  const plaintext = key ? decryptAes128Cbc(ciphertext, key) : null
  const fallbackKey = verifyPlaintext ? keyResult.hostVerifiedKeysByVersion?.[version] : undefined
  if (!fallbackKey) {
    return plaintext
  }
  if (plaintext && verifyPlaintext?.(plaintext)) {
    return plaintext
  }
  const fallback = decryptAes128Cbc(ciphertext, fallbackKey)
  return fallback && verifyPlaintext?.(fallback) ? fallback : plaintext
}

function decryptAes128Cbc(ciphertext: Buffer, key: Buffer): Buffer | null {
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) {
    return null
  }
  try {
    const decipher = createDecipheriv('aes-128-cbc', key, CBC_IV)
    decipher.setAutoPadding(false)
    const raw = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    const pad = raw.at(-1) ?? 0
    if (pad < 1 || pad > 16 || pad > raw.length) {
      return null
    }
    for (let index = raw.length - pad; index < raw.length; index++) {
      if (raw[index] !== pad) {
        return null
      }
    }
    return raw.subarray(0, raw.length - pad)
  } catch {
    return null
  }
}

function decryptAes256Gcm(payload: Buffer, key: Buffer): Buffer | null {
  if (payload.length < 12 + 16) {
    return null
  }
  const nonce = payload.subarray(0, 12)
  const authTag = payload.subarray(-16)
  const ciphertext = payload.subarray(12, -16)
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce)
    decipher.setAuthTag(authTag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()])
  } catch {
    return null
  }
}
