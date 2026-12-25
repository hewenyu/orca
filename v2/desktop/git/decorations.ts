import { computed, effect, signal, type Accessor } from 'nsh'
import { GIT_CHECK_IGNORE_RPC_PATH_LIMIT } from '../../../src/shared/git/paths/git-check-ignore-stdio'
import {
  buildStatusMap,
  buildFolderStatusMap,
  getPathDecoration,
  buildIgnoredSet,
  isPathIgnored
} from '../../../src/shared/git/status/git-path-decoration'
import { STATUS_LABELS } from '../../../src/shared/git/status/git-status-labels'
import type { GitFileStatus } from '../../../src/shared/git/status/git-status-types'
import type { Change, GitService } from './service'
import type { Ink } from '../ui/controls'

type Decoration = { ink: Ink; badge: string }
function mark(status: GitFileStatus): Decoration {
  return { ink: `git-decoration-${status}`, badge: STATUS_LABELS[status] }
}
const conflict: Decoration = { ink: 'destructive', badge: '!' }
const ignored: Decoration = { ink: 'git-decoration-ignored', badge: '' }

export function decoration(change: Change) {
  return change.conflictStatus === 'unresolved' ? conflict : mark(change.status)
}

function changedPaths(changes: Change[]) {
  const files = buildStatusMap(changes)
  const folders = buildFolderStatusMap(changes)
  const conflicts = new Map<string, Decoration>()
  for (const item of changes) {
    if (item.conflictStatus !== 'unresolved') {
      continue
    }
    let path = item.path
    conflicts.set(path, conflict)
    while (path.includes('/')) {
      path = path.slice(0, path.lastIndexOf('/'))
      conflicts.set(path, conflict)
    }
  }
  return { files, folders, conflicts }
}

export function gitDecorations(
  source: GitService,
  tabs: Accessor<string[]>,
  version: Accessor<number>
) {
  const visible = signal<string[]>([])
  const changed = computed(() => changedPaths(source.changes()))
  const excluded = signal(new Set<string>())
  const paths = computed(() => [...new Set([...tabs(), ...visible()])].filter(Boolean).join('\0'))
  let previous: string | undefined
  effect(() => {
    const id = source.current()
    const key = paths()
    version()
    if (previous !== id || !key) {
      excluded.set(new Set())
    }
    previous = id
    if (!id || !key) {
      return
    }
    const controller = new AbortController()
    async function check(workspace: string) {
      const all = key.split('\0')
      const found = new Set<string>()
      for (let i = 0; i < all.length; i += GIT_CHECK_IGNORE_RPC_PATH_LIMIT) {
        const paths = all.slice(i, i + GIT_CHECK_IGNORE_RPC_PATH_LIMIT)
        const reply = await source.read(workspace, 'checkIgnored', { paths }, controller.signal)
        if (controller.signal.aborted) {
          return
        }
        if (Array.isArray(reply)) {
          for (const path of reply) {
            if (typeof path === 'string') {
              found.add(path)
            }
          }
        }
      }
      excluded.set(buildIgnoredSet([...found]))
    }
    const timer = setTimeout(
      () =>
        void check(id).catch(() => {
          if (!controller.signal.aborted) {
            excluded.set(new Set())
          }
        }),
      100
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  })
  function get(path: string) {
    const { files, folders, conflicts } = changed()
    const state = getPathDecoration(files, path) ?? getPathDecoration(folders, path)
    return (
      getPathDecoration(conflicts, path) ??
      (state ? mark(state) : isPathIgnored(excluded(), path) ? ignored : undefined)
    )
  }
  return { get, visible }
}
