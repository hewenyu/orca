import { stat } from 'node:fs/promises'
import { join } from 'node:path'

// Codex's FileModelsCache TTL (5m); an unchanged older models_cache.json indicates bundled fallback.
const CODEX_MODELS_CACHE_TTL_MS = 5 * 60_000

export type CodexModelsCacheStat = { mtimeMs: number; size: number; ino: number }
export async function readCodexModelsCacheStat(
  homePath: string
): Promise<CodexModelsCacheStat | null> {
  try {
    const info = await stat(join(homePath, 'models_cache.json'))
    return { mtimeMs: info.mtimeMs, size: info.size, ino: info.ino }
  } catch {
    return null
  }
}

export function isCodexOfflineBundledFallback(input: {
  usesLocalModelCatalog: boolean
  cacheBefore: CodexModelsCacheStat | null
  cacheAfter: CodexModelsCacheStat | null
  now: number
}): boolean {
  // Some CLI installations never write a cache. Only a previously observed cache
  // can give us evidence of an offline fallback without querying the user's account.
  if (input.usesLocalModelCatalog || input.cacheBefore === null) {
    return false
  }
  const { cacheBefore, cacheAfter } = input
  if (cacheAfter === null) {
    return true
  }
  const cacheUpdated =
    cacheAfter.mtimeMs !== cacheBefore.mtimeMs ||
    cacheAfter.size !== cacheBefore.size ||
    cacheAfter.ino !== cacheBefore.ino
  return !cacheUpdated && input.now - cacheAfter.mtimeMs > CODEX_MODELS_CACHE_TTL_MS
}
