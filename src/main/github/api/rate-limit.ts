import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  getGhRateLimitBlockedUntilMs,
  ghRateLimitScopeKey,
  type GhRateLimitBucket
} from '../../git/command-runner/hosted-cli/gh-rate-limit-breaker'

export type RateLimitBucketKind = GhRateLimitBucket

/** Only a refusal from a real request pauses work. No probes or cached account budgets. */
export function repositoryRateLimitGuard(
  repository: { host?: string } | null | undefined,
  bucket: RateLimitBucketKind,
  execution?: { cwd?: string; wslDistro?: string; host?: string }
): { blocked: false } | { blocked: true; resetAt: number } {
  const distro =
    execution?.wslDistro ?? (execution?.cwd ? parseWslUncPath(execution.cwd)?.distro : undefined)
  const scope = ghRateLimitScopeKey(
    distro ? `wsl:${distro.toLowerCase()}` : 'native',
    repository?.host ?? execution?.host ?? process.env.GH_HOST ?? 'github.com'
  )
  const until = getGhRateLimitBlockedUntilMs(bucket, Date.now(), scope)
  return until === null ? { blocked: false } : { blocked: true, resetAt: Math.ceil(until / 1000) }
}
