import { tr } from '../i18n/language'
import { STATUS_LABELS } from '../../../src/shared/git/status/git-status-labels'
import { record } from '../shell/catalog'
import type { GitStatusEntry as Change } from '../../../src/shared/git/status/git-status-types'
function isChange(value: unknown): value is Change {
  return (
    record(value) &&
    typeof value.path === 'string' &&
    typeof value.status === 'string' &&
    Object.hasOwn(STATUS_LABELS, value.status) &&
    (value.area === 'staged' || value.area === 'unstaged' || value.area === 'untracked')
  )
}
export function status(value: unknown) {
  if (!record(value) || !Array.isArray(value.entries) || !value.entries.every(isChange)) {
    throw new Error(tr('Git returned an invalid status.'))
  }
  if (typeof value.readError === 'string' && value.readError.trim()) {
    throw new Error(tr('Git status failed. {{error}}', { error: value.readError }))
  }
  if (value.didHitLimit === true) {
    throw new Error(
      tr(
        'Git returned only part of the change list. Reduce the changes or use a terminal, then refresh.'
      )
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
    upstreamName: typeof remote.upstreamName === 'string' ? remote.upstreamName : undefined,
    ahead: Number(remote.ahead ?? 0),
    behind: Number(remote.behind ?? 0)
  }
}
export type Status = ReturnType<typeof status>
