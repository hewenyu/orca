import { sleepingChats } from '../workspaces/sleep'
import { activityFeed, focusTarget, type ActivityTarget } from './activity'
import { watchIdleAgents } from '../settings/experiments/idle'
import { shortcuts } from '../shortcuts/registry'
import { desktopAlerts, alertFeed } from '../settings/alerts'
import { updates } from '../settings/updates'
import { editWorkspace } from '../folders/catalog'
import { cleanup, computed, signal, effect } from 'nsh'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../src/shared/workspace/identity/floating-workspace-id'
import type { RuntimeRpcClient } from '../runtime'
import type { Surface } from './surface'
export type { Surface } from './surface'
import type { draftStore } from '../chat/open'
import type { BufferModel, Documents } from '../editor/buffers'
import type { reviews } from '../git/review'
import { createPorts } from '../inspector/listeners'
import { gitDecorations } from '../git/decorations'
import { createGit } from '../git/service'
import { locations } from '../editor/locations'
import type { EntryEdit } from '../explorer/menu'
import { fileHistory } from '../explorer/history'
import { watchFiles } from '../editor/watch'
import { createDock } from '../panes/layout'
import { terminalStreams } from '../panes/terminal-streams'
import { createCatalog, errorText, record, type Workspace } from './catalog'
import { hostSettings } from '../settings/host'
import { settingsNavigation, type Page } from '../settings/routes'
import type { preferences, RailItem } from './preferences'
type Notice = { id: number; message: string; danger: boolean }
export function createDesktop(
  client: RuntimeRpcClient,
  pid: number,
  documents: Documents,
  drafts: ReturnType<typeof draftStore>,
  notes: ReturnType<typeof reviews>,
  prefs: ReturnType<typeof preferences>
) {
  const surface = signal<Surface | null>(null)
  const section = signal<RailItem>('workspaces')
  const skillsLeft = signal(false)
  const left = () => (section() === 'skills' ? skillsLeft : prefs.left)
  const leftVisible = () => left()()
  const toggleLeft = () => left().update((v) => !v)
  const notices = signal<Notice[]>([])
  const filesVersion = signal(0)
  const activeCode = signal<BufferModel>()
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
  const release = updates(prefs, toast)
  const settings = hostSettings(client, fail)
  const route = settingsNavigation()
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
        settings.receive(event.settings)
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
  const streams = terminalStreams(client, fail)
  const git = computed(() => catalog.project()?.kind === 'git')
  const source = createGit(client, catalog.active, git, filesVersion, documents, toast)
  const decorations = gitDecorations(
    source,
    () => dock.layout()?.editorFiles.map((file) => file.relativePath) ?? [],
    filesVersion
  )
  const { sessions, notifications, readAt, subscribed, liveAgents, attention, activity } =
    activityFeed(client, fail)
  function openTarget(event: ActivityTarget) {
    const tree = catalog.worktrees().find((w) => w.id === event.worktreeId && !w.isArchived)
    if (!tree) {
      show('activity')
      return
    }
    select(tree.id)
    focusTarget(dock, tree.id, event)
  }
  const alerts = desktopAlerts(settings, prefs, openTarget, fail)
  const stopNotifications = alertFeed(
    client,
    notifications,
    (event) =>
      run(alerts.receive(event, section() === 'workspaces' && event.worktreeId === workspace())),
    fail
  )
  const available = computed(
    () => prefs.loaded() && catalog.ready() && dock.ready() && subscribed()
  )
  watchIdleAgents(client, settings, sessions, catalog.worktrees, workspace, dock, fail)
  const shortcutsStore = shortcuts(client, settings)
  const terminalShortcuts = computed(() => prefs.device.flag('appShortcuts'))
  const entryEdit = signal<EntryEdit>()
  const entryFocus = signal<string>()
  const naming = computed(() => !!entryFocus() && entryFocus() === entryEdit()?.key)
  effect(() => {
    const entry = entryEdit()
    if (
      entry &&
      (entry.workspace !== catalog.activeId() ||
        !prefs.right() ||
        prefs.panel() !== 'files' ||
        section() === 'settings' ||
        section() === 'skills')
    ) {
      entryEdit.set(undefined)
    }
  })
  const filesSearch = signal(false)
  const filesSearchVisible = computed(
    () =>
      filesSearch() &&
      prefs.panel() === 'files' &&
      prefs.right() &&
      section() !== 'skills' &&
      section() !== 'settings'
  )
  const searchFocus = signal(0)
  function search() {
    surface.set(null)
    prefs.panel.set('files')
    prefs.right.set(true)
    entryEdit.set(undefined)
    filesSearch.set(true)
    searchFocus.update((n) => n + 1)
  }
  function open(target: Surface) {
    surface.set(target)
  }
  function show(item: RailItem) {
    section.set(item)
    if (item === 'skills') {
      skillsLeft.set(false)
    } else if (item !== 'settings') {
      prefs.left.set(true)
    }
  }
  function showSettings(page: Page) {
    route.go(page)
    surface.set(null)
    show('settings')
  }
  function showProject(id: string) {
    route.project(id)
    surface.set(null)
    show('settings')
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
  const ports = createPorts(client, catalog.activeId)
  async function editTree(tree: Workspace, patch: Record<string, unknown>) {
    await editWorkspace(client, tree, patch)
    await catalog.refresh()
  }
  run(catalog.refresh())
  cleanup(() => {
    closed = true
    clearInterval(timer)
    for (const alarm of timeouts.values()) {
      clearTimeout(alarm)
    }
    void stopSettings().catch(() => {})
    void stopNotifications().catch(() => {})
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
    release,
    alerts,
    settings,
    route,
    showSettings,
    showProject,
    catalog,
    dock,
    ...streams,
    surface,
    open,
    section,
    leftVisible,
    toggleLeft,
    show,
    select,
    navigate,
    floating,
    floatingEnabled,
    workspace,
    sessions,
    liveAgents,
    asleepChats: sleepingChats(client),
    openTarget,
    notifications,
    readAt,
    attention,
    activity,
    clock,
    busy,
    git,
    source,
    decorations,
    reviews: notes,
    command,
    ports,
    activeCode,
    goTo,
    filesVersion,
    fileHistory: fileHistory(),
    locations: locations(),
    search,
    terminalShortcuts,
    shortcuts: shortcutsStore,
    scrollback,
    entryEdit,
    entryFocus,
    naming,
    filesSearch,
    filesSearchVisible,
    searchFocus,
    available,
    editTree
  }
}
export type Desktop = ReturnType<typeof createDesktop>
export type ShellProps = { app: Desktop }
