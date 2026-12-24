import { cleanup, computed, signal, effect } from 'nsh'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../src/shared/workspace/identity/floating-workspace-id'
import type { RuntimeRpcClient } from '../runtime'
import type { Target } from '../console/commands'
import type { draftStore } from '../chat/open'
import type { Documents } from '../editor/buffers'
import type { reviews } from '../git/review'
import { createGit } from '../git/service'
import { fileHistory } from '../explorer/history'
import { watchFiles } from '../editor/watch'
import { createDock } from '../panes/layout'
import { terminalStreams } from '../panes/terminal-streams'
import { createCatalog, errorText, record, records, type Project, type Workspace } from './catalog'
import { preferences, type RailItem } from './preferences'
export type Surface =
  | {
      kind:
        | 'add'
        | 'browse'
        | 'create'
        | 'clone'
        | 'jump'
        | 'quick'
        | 'onboarding'
        | 'resource'
        | 'cleanup'
        | 'security'
        | 'floating'
    }
  | { kind: 'commands'; target: Target }
  | { kind: 'tree'; project: Project }
  | { kind: 'rename'; tree: Workspace }
  | { kind: 'omnibox'; group: string; point?: { x: number; y: number } }
  | {
      kind: 'confirm'
      title: string
      description: string
      action: string
      run: () => Promise<unknown>
    }
  | { kind: 'title'; title: string; initial: string; save: (text: string) => Promise<unknown> }
type Notice = { id: number; message: string; danger: boolean }
export function createDesktop(
  client: RuntimeRpcClient,
  pid: number,
  documents: Documents,
  drafts: ReturnType<typeof draftStore>,
  notes: ReturnType<typeof reviews>
) {
  const surface = signal<Surface | null>(null)
  const section = signal<RailItem>('workspaces')
  const notices = signal<Notice[]>([])
  const sessions = signal<Record<string, unknown>[]>([])
  const notifications = signal<Record<string, unknown>[]>([])
  const readAt = signal(0)
  const ports = signal<Record<string, unknown>[]>([])
  const filesVersion = signal(0)
  const file = signal('')
  const line = signal<number>()
  const goTo = signal<{ path: string; line: number; column: number }>()
  const busy = signal(false)
  const clock = signal(Date.now())
  const timer = setInterval(() => clock.set(Date.now()), 30000)
  const timeouts = new Map<number, ReturnType<typeof setTimeout>>()
  let serial = 0
  let closed = false
  function dismiss(id: number) {
    clearTimeout(timeouts.get(id))
    timeouts.delete(id)
    notices.update((all) => all.filter((n) => n.id !== id))
  }
  function toast(message: string, danger = false) {
    if (closed || !message || notices().some((n) => n.message === message)) {
      return
    }
    const id = ++serial
    notices.update((all) => [...all.slice(-3), { message, danger, id }])
    if (!danger || available()) {
      timeouts.set(
        id,
        setTimeout(() => dismiss(id), danger ? 9000 : 4000)
      )
    }
  }
  const fail = (error: unknown) => toast(errorText(error), true)
  const run = (action: Promise<unknown>) => {
    void action.catch(fail)
  }
  const prefs = preferences(fail)
  const catalog = createCatalog(client, fail)
  const floatingEnabled = signal(false)
  const floating = signal(false)
  const workspace = computed(() =>
    floating() && floatingEnabled() ? FLOATING_TERMINAL_WORKTREE_ID : catalog.activeId()
  )
  const dock = createDock(client, workspace, prefs, documents, fail)
  effect(() => {
    if (dock.ready()) {
      notes.retain(dock.openTabs())
    }
  })
  watchFiles(client, catalog.activeId, () => filesVersion.update((v) => v + 1), fail)
  const scrollback = signal(5000)
  const stopSettings = client.subscribe(
    'settings.subscribe',
    {},
    (event) => {
      if (record(event) && record(event.settings)) {
        floatingEnabled.set(event.settings.floatingTerminalEnabled === true)
        const rows = event.settings.terminalScrollbackRows
        if (typeof rows === 'number' && Number.isInteger(rows) && rows >= 0) {
          scrollback.set(rows)
        }
        if (!floatingEnabled()) {
          floating.set(false)
        }
      }
    },
    fail
  )
  const connect = terminalStreams(client, fail)
  const git = computed(() => catalog.project()?.kind === 'git')
  const source = createGit(client, catalog.active, git, filesVersion, documents, toast)
  const subscribed = signal(false)
  const stop = client.subscribe(
    'agentStatus.subscribe',
    {},
    (event) => {
      if (record(event) && Array.isArray(event.rows)) {
        sessions.set(records(event.rows))
        subscribed.set(true)
      }
    },
    fail
  )
  const stopNotifications = client.subscribe(
    'notifications.subscribe',
    {},
    (event) => {
      if (record(event) && event.type === 'ready') {
        run(
          client
            .call('notifications.getMissedSince', { lastSeenSeq: 0, epoch: event.epoch })
            .then((result) => {
              if (!closed && record(result)) {
                notifications.update((values) => {
                  const seen = new Set(values.map((v) => v.notificationSeq))
                  const history = records(result.notifications)
                    .toReversed()
                    .filter((item) => !seen.has(item.notificationSeq))
                  return [...values, ...history].slice(0, 100)
                })
              }
            })
        )
      } else if (record(event) && event.type !== 'end') {
        notifications.update((values) => [event, ...values].slice(0, 100))
      }
    },
    fail
  )
  const attention = computed(() =>
    sessions().filter((row) => row.state === 'waiting' || row.state === 'blocked')
  )
  const available = computed(
    () => prefs.loaded() && catalog.ready() && dock.ready() && subscribed()
  )
  const terminalShortcuts = signal(true)
  const filesSearch = signal(false)
  const searchFocus = signal(0)
  function search() {
    surface.set(null)
    prefs.panel.set('files')
    prefs.right.set(true)
    filesSearch.set(true)
    searchFocus.update((n) => n + 1)
  }
  function open(target: Surface) {
    surface.set(target)
  }
  function show(item: RailItem) {
    section.set(item)
    prefs.left.set(true)
  }
  function navigate(delta: -1 | 1) {
    floating.set(false)
    section.set('workspaces')
    catalog.navigate(delta)
  }
  function select(id: string) {
    floating.set(false)
    section.set('workspaces')
    catalog.select(id)
    surface.set(null)
    const current = catalog.active()
    if (current?.id === id && current.isUnread) {
      run(editTree(current, { isUnread: false, acknowledgeAttention: true }))
    }
  }
  function command(type: string, params: Record<string, unknown>) {
    run(dock.command(type, params))
  }
  async function loadPorts() {
    const id = catalog.activeId()
    if (!id) {
      return
    }
    const result = await client.call('workspacePorts.scan', { worktree: `id:${id}` })
    if (record(result) && catalog.activeId() === id) {
      ports.set(records(result.ports).filter((port) => port.kind !== 'external'))
    }
  }
  async function editTree(tree: Workspace, patch: Record<string, unknown>) {
    await client.call('worktree.set', { worktree: `id:${tree.id}`, ...patch })
    await catalog.refresh()
  }
  effect(() => {
    const id = catalog.activeId()
    ports.set([])
    if (id) {
      run(loadPorts())
    }
  })
  run(catalog.refresh())
  cleanup(() => {
    closed = true
    clearInterval(timer)
    for (const alarm of timeouts.values()) {
      clearTimeout(alarm)
    }
    void stopSettings().catch(() => {})
    void stopNotifications().catch(() => {})
    void stop().catch(() => {})
  })
  return {
    client,
    pid,
    documents,
    drafts,
    run,
    fail,
    toast,
    dismiss,
    notices,
    prefs,
    catalog,
    dock,
    connect,
    surface,
    open,
    section,
    show,
    select,
    navigate,
    floating,
    floatingEnabled,
    workspace,
    sessions,
    notifications,
    readAt,
    attention,
    clock,
    busy,
    git,
    source,
    reviews: notes,
    command,
    loadPorts,
    ports,
    file,
    line,
    goTo,
    filesVersion,
    fileHistory: fileHistory(),
    search,
    terminalShortcuts,
    scrollback,
    filesSearch,
    searchFocus,
    available,
    editTree
  }
}
export type Desktop = ReturnType<typeof createDesktop>
export type ShellProps = { app: Desktop }
