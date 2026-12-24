export function normalizePathForContainment(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const normalized = trimmed.replaceAll('\\', '/').replace(/\/+/g, '/').replace(/\/+$/, '')
  if (!normalized) {
    return '/'
  }
  return process.platform === 'linux' ? normalized : normalized.toLowerCase()
}

export function buildHeldFileAncestorKeySet(filePaths: readonly string[]): ReadonlySet<string> {
  const keys = new Set<string>()
  for (const raw of filePaths) {
    let current = normalizePathForContainment(raw)
    while (current) {
      keys.add(current)
      const slash = current.lastIndexOf('/')
      if (slash <= 0) {
        if (slash === 0) {
          keys.add('/')
        }
        break
      }
      current = current.slice(0, slash)
    }
  }
  return keys
}
