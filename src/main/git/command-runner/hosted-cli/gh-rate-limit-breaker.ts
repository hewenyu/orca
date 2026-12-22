/** Share primary-limit blocks across gh calls; no imports to avoid runner/prober cycles. */

export type GhRateLimitBucket = 'core' | 'search' | 'graphql'

// Back off after actual refusals without starting background CLI probes.
const FALLBACK_BLOCK_MS: Record<GhRateLimitBucket, number> = {
  search: 70_000,
  core: 5 * 60_000,
  graphql: 5 * 60_000
}

export function ghRateLimitScopeKey(runtime: string, host: string): string {
  return `${runtime}:${host.toLowerCase()}`
}

const DEFAULT_SCOPE = ghRateLimitScopeKey('native', 'github.com')
const GH_RATE_LIMIT_BLOCK_MAX_ENTRIES = 1024
const blockedUntilMsByScopeAndBucket = new Map<string, number>()

function breakerKey(bucket: GhRateLimitBucket, scope = DEFAULT_SCOPE): string {
  return `${scope}\0${bucket}`
}

// gh api flags that take a separate value, so the endpoint arg can be found.
export const GH_API_VALUE_FLAGS = new Set([
  '--cache',
  '--jq',
  '-q',
  '--method',
  '-X',
  '--field',
  '-F',
  '--raw-field',
  '-f',
  '--header',
  '-H',
  '--hostname',
  '--input',
  '--template',
  '-t',
  '--preview',
  '-p'
])

const GH_API_SHORT_VALUE_FLAGS = new Set(['X', 'f', 'F', 'H', 'q', 't', 'p'])

/** Parses spf13/pflag short clusters (e.g. `-iXPOST`, `-if`, `-HX-Foo:1`) into the first value flag and optional inline value. */
export function parseGhApiShortValueFlag(
  arg: string
): { flag: string; inlineValue?: string } | null {
  if (!arg.startsWith('-') || arg.startsWith('--') || arg.length < 2) {
    return null
  }
  for (let j = 1; j < arg.length; j++) {
    const ch = arg[j]
    if (ch === '=') {
      return null
    }
    if (GH_API_SHORT_VALUE_FLAGS.has(ch)) {
      if (j + 1 === arg.length) {
        return { flag: ch }
      }
      return { flag: ch, inlineValue: arg[j + 1] === '=' ? arg.slice(j + 2) : arg.slice(j + 1) }
    }
  }
  return null
}

export function findGhApiEndpoint(args: readonly string[]): string | null {
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--') {
      return args[i + 1] ?? null
    }
    if (!arg.startsWith('-')) {
      return arg
    }
    if (GH_API_VALUE_FLAGS.has(arg)) {
      i++
      continue
    }
    const shortFlag = parseGhApiShortValueFlag(arg)
    if (shortFlag && shortFlag.inlineValue === undefined) {
      i++
    }
  }
  return null
}

// gh serves these over GraphQL; a mixed REST trip (e.g. GHES `pr edit` reviewers) is corrected by the reset probe.
const GH_GRAPHQL_SUBCOMMANDS = new Map<string, ReadonlySet<string>>([
  ['issue', new Set(['close', 'edit', 'list', 'reopen', 'view'])],
  [
    'pr',
    new Set(['checks', 'close', 'create', 'edit', 'list', 'merge', 'ready', 'reopen', 'view'])
  ],
  ['repo', new Set(['view'])]
])

export function classifyGhRateLimitBucket(args: readonly string[]): GhRateLimitBucket {
  const command = args[0]
  if (command === 'search') {
    return 'search'
  }
  if (command !== 'api') {
    return GH_GRAPHQL_SUBCOMMANDS.get(command)?.has(args[1]) ? 'graphql' : 'core'
  }
  const endpoint = findGhApiEndpoint(args)
  if (!endpoint) {
    return 'core'
  }
  const path = endpoint.replace(/^\//, '')
  if (path.startsWith('search/')) {
    return 'search'
  }
  if (path === 'graphql' || path.startsWith('graphql?')) {
    return 'graphql'
  }
  return 'core'
}

/** Never block rate_limit: it refines the breaker's reset time. */
export function isGhRateLimitProbe(args: readonly string[]): boolean {
  if (args[0] !== 'api') {
    return false
  }
  const endpoint = findGhApiEndpoint(args)
  return endpoint === 'rate_limit' || endpoint === '/rate_limit'
}

/** `gh auth token …` is a local keyring read that never reaches the API, so a tripped breaker must not gate it. */
export function isGhLocalOnlyCommand(args: readonly string[]): boolean {
  return args[0] === 'auth' && args[1] === 'token'
}

/** Recognize primary limits (GraphQL says "already exceeded"); secondary limits use Retry-After handling. */
export function isGhPrimaryRateLimitStderr(stderr: string): boolean {
  const s = stderr.toLowerCase()
  return /api rate limit (?:already )?exceeded/.test(s) && !s.includes('secondary rate limit')
}

export function recordGhPrimaryRateLimit(
  bucket: GhRateLimitBucket,
  blockedUntilMs: number,
  scope = DEFAULT_SCOPE
): void {
  const key = breakerKey(bucket, scope)
  const existing = blockedUntilMsByScopeAndBucket.get(key) ?? 0
  // Bound pasted-host state and refresh insertion order so one-off failures cannot grow the map forever.
  blockedUntilMsByScopeAndBucket.delete(key)
  blockedUntilMsByScopeAndBucket.set(key, Math.max(existing, blockedUntilMs))
  while (blockedUntilMsByScopeAndBucket.size > GH_RATE_LIMIT_BLOCK_MAX_ENTRIES) {
    const oldestKey = blockedUntilMsByScopeAndBucket.keys().next().value
    if (oldestKey === undefined) {
      break
    }
    blockedUntilMsByScopeAndBucket.delete(oldestKey)
  }
}

export function clearGhRateLimitBlock(bucket: GhRateLimitBucket, scope = DEFAULT_SCOPE): void {
  blockedUntilMsByScopeAndBucket.delete(breakerKey(bucket, scope))
}

export function getGhRateLimitBlockedUntilMs(
  bucket: GhRateLimitBucket,
  nowMs: number = Date.now(),
  scope = DEFAULT_SCOPE
): number | null {
  for (const [key, blockedUntil] of blockedUntilMsByScopeAndBucket) {
    if (blockedUntil <= nowMs) {
      blockedUntilMsByScopeAndBucket.delete(key)
    }
  }
  const key = breakerKey(bucket, scope)
  const blockedUntil = blockedUntilMsByScopeAndBucket.get(key)
  if (blockedUntil === undefined) {
    return null
  }
  if (blockedUntil <= nowMs) {
    blockedUntilMsByScopeAndBucket.delete(key)
    return null
  }
  // Refresh active scopes so one-off hosts evict colder blocks first.
  blockedUntilMsByScopeAndBucket.delete(key)
  blockedUntilMsByScopeAndBucket.set(key, blockedUntil)
  return blockedUntil
}

/** @internal — cache-bound tests only. */
export function _getGhRateLimitBlockCount(): number {
  return blockedUntilMsByScopeAndBucket.size
}

export function notifyGhPrimaryRateLimit(bucket: GhRateLimitBucket, scope = DEFAULT_SCOPE): void {
  recordGhPrimaryRateLimit(bucket, Date.now() + FALLBACK_BLOCK_MS[bucket], scope)
}

export function createGhRateLimitBlockedError(
  bucket: GhRateLimitBucket,
  blockedUntilMs: number
): Error & { stderr: string; ghRateLimitBlocked: true } {
  const resetsIn = Math.max(1, Math.ceil((blockedUntilMs - Date.now()) / 1000))
  // Match classifyGhError's rate_limited classification rather than HTTP 403 permission_denied.
  const message = `GitHub API rate limit exceeded (${bucket}); retrying in ~${resetsIn}s without spawning gh.`
  return Object.assign(new Error(message), {
    stderr: message,
    ghRateLimitBlocked: true as const
  })
}

/** @internal — test-only */
export function _resetGhRateLimitBreaker(): void {
  blockedUntilMsByScopeAndBucket.clear()
}
