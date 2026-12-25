import { signal, computed, cleanup } from 'nsh'
import type { Desktop } from '../shell/desktop'
import { errorText, record, records, type Workspace } from '../shell/catalog'
import { tr } from '../i18n/language'
import { pendingWorkspaces } from './protect'
import { cleanupLabel } from './cleanup-labels'

export const presets = ['All', 'Merged', 'Idle 30d+', 'No changes', 'Has changes'] as const
type Preset = (typeof presets)[number]
type Review = {
  worktreeId: string
  instanceId: string
  branch: string
  path: string
  fingerprint: string
}
type Entry = {
  id: string
  repo: string
  name: string
  branch: string
  path: string
  time: number
  reason: string
  filters: Preset[]
  review?: Review
}

function entry(
  tree: Workspace,
  row: Record<string, unknown>,
  active: string,
  dirty: boolean
): Entry {
  const id = tree.id
  const git = record(row.git) ? row.git : {}
  const files = record(git.atRiskLocalFiles) ? git.atRiskLocalFiles : null
  const blockers = Array.isArray(row.blockers) ? row.blockers.map(String) : ['git-status-error']
  const reasons = Array.isArray(row.reasons) ? row.reasons.map(String) : []
  const time = Number(row.lastActivityAt)
  const filters: Preset[] = ['All']
  if (reasons.includes('merged')) {
    filters.push('Merged')
  }
  if (Number.isFinite(time) && time > 0 && Date.now() - time >= 30 * 86400000) {
    filters.push('Idle 30d+')
  }
  if (dirty) {
    blockers.unshift('dirty-editor-buffer')
  }
  if (
    git.clean === false ||
    files?.count ||
    blockers.some((b) => ['unpushed-commits', 'dirty-editor-buffer', 'ignored-files'].includes(b))
  ) {
    filters.push('Has changes')
  } else if (
    git.clean === true &&
    !blockers.some((b) => b === 'unknown-base' || b === 'git-status-error')
  ) {
    filters.push('No changes')
  }
  if (active === id) {
    blockers.unshift('active-workspace')
  }
  if (tree.isPinned) {
    blockers.unshift('pinned')
  }
  if (files?.count) {
    blockers.unshift('ignored-files')
  }
  const review =
    !blockers.length &&
    tree.instanceId &&
    row.path === tree.path &&
    row.repoId === tree.repoId &&
    row.executionHostId === 'local' &&
    row.connectionId === null &&
    typeof row.branch === 'string' &&
    row.branch &&
    row.branch === tree.branch.replace(/^refs\/heads\//, '') &&
    typeof row.fingerprint === 'string' &&
    row.fingerprint &&
    git.clean === true &&
    typeof git.checkedAt === 'number' &&
    !git.missingCheckout &&
    files?.complete === true &&
    files.count === 0
      ? {
          worktreeId: id,
          instanceId: tree.instanceId,
          branch: row.branch,
          path: tree.path,
          fingerprint: row.fingerprint
        }
      : undefined
  return {
    id,
    repo: String(row.repoName ?? ''),
    name: tree.displayName || String(row.branch),
    time,
    filters,
    branch: tree.branch,
    path: tree.path,
    reason: blockers[0] || (review ? reasons[0] : 'git-unknown') || '',
    review
  }
}

async function readAll(app: Desktop, abort: AbortSignal) {
  await app.catalog.refresh()
  abort.throwIfAborted()
  const trees = app.catalog.worktrees()
  const ids = trees
    .filter((t) => !t.isMainWorktree && (t.hostId ?? 'local') === 'local')
    .map((t) => t.id)
  const rows = new Map<string, Record<string, unknown>>()
  for (let start = 0; start < ids.length; start += 500) {
    const result = await app.client.call(
      'workspaceCleanup.scan',
      {
        worktreeIds: ids.slice(start, start + 500),
        includeAllWorkspaces: true,
        refreshActivity: true
      },
      120000,
      abort
    )
    if (
      !record(result) ||
      !Array.isArray(result.candidates) ||
      !Array.isArray(result.errors) ||
      result.errors.length
    ) {
      throw new Error(tr('Some workspaces could not be checked.'))
    }
    for (const row of records(result.candidates)) {
      if (
        typeof row.worktreeId === 'string' &&
        row.executionHostId === 'local' &&
        Array.isArray(row.blockers) &&
        !row.blockers.some((b) => b === 'main-worktree' || b === 'folder-repo')
      ) {
        rows.set(row.worktreeId, row)
      }
    }
  }
  const pending = pendingWorkspaces(app)
  const entries = trees.flatMap((tree) => {
    const row = rows.get(tree.id)
    return row ? [entry(tree, row, app.catalog.activeId(), pending.has(tree.id))] : []
  })
  return { entries, hidden: trees.length - entries.filter((row) => row.review).length }
}

export function reviewCleanup(app: Desktop) {
  const query = signal('')
  const preset = signal<Preset>('All')
  const order = signal('oldest')
  const selected = signal(new Set<string>())
  const data = signal<{ entries: Entry[]; hidden: number }>({ entries: [], hidden: 0 })
  const status = signal('')
  const scanned = signal(0)
  const busy = signal(false)
  const error = signal('')
  const confirming = signal(false)
  const controller = new AbortController()
  cleanup(() => controller.abort())
  async function reload() {
    if (busy()) {
      return
    }
    const previous = new Map(chosen().map((item) => [item.id, item.review]))
    selected.set(new Set())
    status.set('')
    busy.set(true)
    error.set('')
    try {
      const next = await readAll(app, controller.signal)
      const same = next.entries.filter((item) => {
        const last = previous.get(item.id)
        return (
          last &&
          item.review &&
          last.instanceId === item.review.instanceId &&
          last.fingerprint === item.review.fingerprint &&
          last.path === item.path
        )
      })
      data.set(next)
      selected.set(new Set(same.map((item) => item.id)))
      scanned.set(Date.now())
    } catch (e) {
      data.set({ entries: [], hidden: 0 })
      if (!controller.signal.aborted) {
        error.set(errorText(e))
      }
    } finally {
      busy.set(false)
    }
  }
  const matched = computed(() => {
    const text = query().trim().toLowerCase()
    return data().entries.filter(
      (row) =>
        !text ||
        [row.repo, row.name, row.path, row.branch].some((part) =>
          part?.toLowerCase().includes(text)
        )
    )
  })
  const visible = computed(() =>
    matched()
      .filter((row) => row.filters.includes(preset()))
      .sort((a, b) => (a.time - b.time) * (order() === 'oldest' ? 1 : -1))
  )
  const chosen = computed(() => data().entries.filter((item) => selected().has(item.id)))
  const eligible = computed(() => visible().filter((row) => row.review))
  const all = computed(
    () => eligible().length > 0 && eligible().every((row) => selected().has(row.id))
  )
  function toggle(items: Entry[], on: boolean) {
    const next = new Set(selected())
    for (const item of items) {
      if (item.review) {
        if (on) {
          next.add(item.id)
        } else {
          next.delete(item.id)
        }
      }
    }
    selected.set(next)
  }
  void reload()
  return {
    query,
    preset,
    order,
    matched,
    visible,
    chosen,
    eligible,
    all,
    toggle,
    selected,
    confirming,
    data,
    status,
    scanned,
    busy,
    error,
    reload
  }
}

export function rowDetails(item: Entry) {
  if (item.review && item.filters.includes('Merged')) {
    return tr('Merged')
  }
  if (item.review && item.filters.includes('Idle 30d+')) {
    return tr('Idle')
  }
  if (item.review && item.filters.includes('No changes')) {
    return tr('No changes')
  }
  return item.reason ? cleanupLabel(item.reason) : tr('No matching rules')
}
export function scanTime(time: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - time) / 1000))
  if (seconds < 30) {
    return tr('Scanned just now')
  }
  if (seconds < 60) {
    return tr('Scanned {{count}}s ago', { count: seconds })
  }
  if (seconds < 3600) {
    return tr('Scanned {{count}}m ago', { count: Math.floor(seconds / 60) })
  }
  return tr('Scanned {{count}}h ago', { count: Math.floor(seconds / 3600) })
}

export function activityTime(time: number, now: number) {
  if (!Number.isFinite(time) || time <= 0) {
    return tr('Activity unknown')
  }
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) {
    return tr('Just now')
  }
  if (minutes < 60) {
    return tr('{{value0}}m ago', { value0: minutes })
  }
  if (minutes < 1440) {
    return tr('{{value0}}h ago', { value0: Math.floor(minutes / 60) })
  }
  return tr('{{value0}}d ago', { value0: Math.floor(minutes / 1440) })
}
