import { tr } from '../i18n/language'
import {
  workspaceKeyOfRow,
  folderIdOfSelector
} from '../../../src/shared/workspace/identity/workspace-scope'
import { attachedTrees, folderCatalog } from '../folders/catalog'
import type { RepoIcon } from '../../../src/shared/repository/appearance/repo-icon'
import { record } from './records'
export { record, records } from './records'
import { signal, batch, computed, cleanup } from 'nsh'
import type { RuntimeRpcClient } from '../runtime'

export type Project = {
  id: string
  displayName: string
  path: string
  kind: 'git' | 'folder'
  groupId?: string
  projectGroupId?: string
  repoIcon?: RepoIcon | null
  hiddenAt?: number
  addedAt?: number
  badgeColor?: string
}
export type Workspace = {
  id: string
  repoId: string
  path: string
  displayName: string
  branch: string
  hostId?: string
  instanceId?: string
  diffComments?: unknown
  mobileDiffReview?: unknown
  linkedPR?: number | null
  linkedGitLabMR?: number | null
  linkedBitbucketPR?: number | null
  linkedAzureDevOpsPR?: number | null
  linkedGiteaPR?: number | null
  parentWorktreeId?: string | null
  childWorktreeIds?: string[]
  head?: string
  isMainWorktree: boolean
  isPinned: boolean
  isUnread: boolean
  isArchived: boolean
  lastActivityAt: number
  comment: string
  workspaceStatus?: string
}
export function isProject(item: unknown): item is Project {
  return (
    record(item) &&
    typeof item.id === 'string' &&
    typeof item.path === 'string' &&
    typeof item.displayName === 'string' &&
    (item.kind === 'folder' || item.kind === 'git')
  )
}
export function isWorkspace(item: unknown): item is Workspace {
  return (
    record(item) &&
    typeof item.id === 'string' &&
    typeof item.repoId === 'string' &&
    typeof item.path === 'string' &&
    typeof item.displayName === 'string' &&
    typeof item.branch === 'string'
  )
}
export function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : 'Operation failed'
  const timeout = /^([a-zA-Z][\w.]+) timed out$/.exec(message)
  return timeout ? tr('{{method}} timed out', { method: timeout[1] }) : tr(message)
}
export function label(item: Workspace) {
  return (
    item.displayName ||
    item.branch.replace(/^refs\/heads\//, '') ||
    item.path.split('/').pop() ||
    item.path
  )
}

export function createCatalog(client: RuntimeRpcClient, fail: (error: unknown) => void) {
  const allProjects = signal<Project[]>([])
  const settingsProjects = computed(() => allProjects().filter((p) => !p.groupId))
  const projects = computed(() => allProjects().filter((p) => !p.hiddenAt))
  const worktrees = signal<Workspace[]>([])
  const lineage = signal<Record<string, unknown>>({})
  const ready = signal(false)
  const activeId = signal('')
  const active = computed(() => worktrees().find((w) => w.id === activeId()))
  const project = computed(() => projects().find((p) => p.id === active()?.repoId))
  const folder = computed(() => !!folderIdOfSelector(activeId()))
  const attached = computed(() => attachedTrees(active(), worktrees(), lineage()))
  const history = signal<string[]>([])
  const position = signal(-1)
  const visited = signal<Record<string, number>>({})
  let dead = false
  let fetching: Promise<void> | undefined
  let preferred: ((tree: Workspace) => boolean) | undefined
  let dirty = false
  let writes = Promise.resolve()
  function select(id: string, move = true, persist = true) {
    const current = worktrees().find((w) => w.id === id)
    if (!current || current.isArchived || dead) {
      return
    }
    if (move && history()[position()] !== id) {
      const next = history()
        .slice(0, position() + 1)
        .concat(id)
        .slice(-100)
      history.set(next)
      position.set(next.length - 1)
    }
    activeId.set(id)
    const stamp = Date.now()
    visited.update((items) => ({ ...items, [id]: stamp }))
    if (!persist) {
      return
    }
    writes = writes
      .then(async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          if (dead || activeId() !== id) {
            return
          }
          const state = await client.call('session.get')
          if (dead || activeId() !== id) {
            return
          }
          if (
            record(state) &&
            record(state.lastVisitedAtByWorktreeId) &&
            Number(state.lastVisitedAtByWorktreeId[id]) > stamp
          ) {
            return
          }
          try {
            const reply = await client.call('session.patchEntries', {
              fields: {
                activeRepoId: current.repoId,
                activeWorktreeId: id,
                activeWorkspaceKey: workspaceKeyOfRow(id),
                activeWorkspaceExecutionHostId: 'local'
              },
              entries: { lastVisitedAtByWorktreeId: { set: { [id]: stamp }, remove: [] } }
            })
            if (!record(reply) || reply.status !== 'applied') {
              throw new Error(tr('The active workspace changed in another window.'))
            }
            return
          } catch (error) {
            if (
              attempt === 3 ||
              !(error instanceof Error && error.message.includes('Read session.get before saving'))
            ) {
              throw error
            }
            await new Promise<void>((resolve) => setTimeout(resolve, 40 * 2 ** attempt))
          }
        }
      })
      .catch(fail)
  }
  function target(delta: -1 | 1) {
    let i = position() + delta
    while (i >= 0 && i < history().length) {
      if (worktrees().some((w) => !w.isArchived && w.id === history()[i])) {
        return i
      }
      i += delta
    }
    return -1
  }
  function navigate(delta: -1 | 1) {
    const i = target(delta)
    if (i !== -1) {
      position.set(i)
      select(history()[i], false)
    }
  }
  async function fetchCatalog(): Promise<void> {
    dirty = false
    const [repos, trees, session, folders] = await Promise.all([
      client.call('repo.list'),
      client.call('worktree.list'),
      ready() ? undefined : client.call('session.get'),
      folderCatalog(client)
    ])
    if (dead) {
      return
    }
    if (dirty) {
      return fetchCatalog()
    }
    if (
      !record(repos) ||
      !Array.isArray(repos.repos) ||
      !record(trees) ||
      !Array.isArray(trees.worktrees)
    ) {
      throw new Error(tr('Could not load the local project catalog.'))
    }
    const nextProjects: Project[] = repos.repos.filter(isProject)
    const nextTrees: Workspace[] = trees.worktrees.filter(isWorkspace)
    nextProjects.push(...folders.projects)
    nextTrees.push(...folders.trees.filter(isWorkspace))
    const hidden = new Set(nextProjects.filter((p) => p.hiddenAt).map((p) => p.id))
    const listed = nextTrees.filter((w) => !hidden.has(w.repoId))
    const visible = listed.filter(
      (w) => !w.isArchived && nextProjects.some((p) => p.id === w.repoId)
    )
    const previous = record(session)
      ? typeof session.activeWorkspaceKey === 'string' &&
        folderIdOfSelector(session.activeWorkspaceKey)
        ? session.activeWorkspaceKey
        : session.activeWorktreeId
      : activeId()
    const prefer = preferred
    preferred = undefined
    const next =
      (prefer && visible.find(prefer)) || visible.find((w) => w.id === previous) || visible[0]
    batch(() => {
      if (record(session) && record(session.lastVisitedAtByWorktreeId)) {
        visited.set(
          Object.fromEntries(
            Object.entries(session.lastVisitedAtByWorktreeId).filter(
              (pair): pair is [string, number] => typeof pair[1] === 'number'
            )
          )
        )
      }
      lineage.set(folders.lineage)
      allProjects.set(nextProjects)
      worktrees.set(listed)
      if (!next) {
        activeId.set('')
      } else if (activeId() !== next.id) {
        select(next.id, true, ready() || !!prefer)
      }
      ready.set(true)
    })
  }
  let changed: ReturnType<typeof setTimeout> | undefined
  function refresh(prefer?: (tree: Workspace) => boolean): Promise<void> {
    clearTimeout(changed)
    if (prefer) {
      preferred = prefer
    }
    if (fetching) {
      dirty = true
      return fetching
    }
    fetching = fetchCatalog().finally(() => {
      fetching = undefined
    })
    return fetching
  }
  const stop = client.subscribe(
    'catalog.subscribe',
    {},
    (event) => {
      if (record(event) && event.type === 'changed') {
        clearTimeout(changed)
        changed = setTimeout(() => {
          void refresh().catch(fail)
        }, 140)
      }
    },
    fail
  )
  cleanup(() => {
    dead = true
    clearTimeout(changed)
    void stop().catch(() => {})
  })
  return {
    projects,
    settingsProjects,
    worktrees,
    active,
    activeId,
    folder,
    attached,
    project,
    ready,
    select,
    navigate,
    target,
    refresh,
    visited
  }
}
