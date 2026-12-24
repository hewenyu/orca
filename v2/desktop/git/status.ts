import { record } from '../shell/catalog'
import type { Change } from './service'
function isChange(value: unknown): value is Change {
  return (
    record(value) &&
    typeof value.path === 'string' &&
    typeof value.status === 'string' &&
    (value.area === 'staged' || value.area === 'unstaged' || value.area === 'untracked')
  )
}
export function status(value: unknown) {
  if (!record(value) || !Array.isArray(value.entries) || !value.entries.every(isChange)) {
    throw new Error('Git returned an invalid status.')
  }
  if (typeof value.readError === 'string' && value.readError.trim()) {
    throw new Error(`Git status failed. ${value.readError}`)
  }
  if (value.didHitLimit === true) {
    throw new Error(
      'Git returned only part of the change list. Reduce the changes or use a terminal, then refresh.'
    )
  }
  const remote = record(value.upstreamStatus) ? value.upstreamStatus : {}
  return {
    entries: value.entries,
    branch: typeof value.branch === 'string' ? value.branch.replace(/^refs\/heads\//, '') : '',
    head: typeof value.head === 'string' ? value.head : '',
    operation: typeof value.conflictOperation === 'string' ? value.conflictOperation : 'unknown',
    identity:
      typeof value.operationRunIdentity === 'string' ? value.operationRunIdentity : undefined,
    upstream: remote.hasUpstream === true,
    ahead: Number(remote.ahead ?? 0),
    behind: Number(remote.behind ?? 0)
  }
}
export type Status = ReturnType<typeof status>
