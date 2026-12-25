import { tr } from '../i18n/language'
import { label } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'
import { railItems, railNames } from '../shell/menus'
import type { Glyph } from '../ui/controls'

export type Scope = 'All' | 'Chats & Terminals' | 'Workspaces' | 'Actions'

export type Destination = {
  title: string
  section: string
  icon?: Glyph
  project?: string
  tree?: string
  branch?: string
  time?: number
  open: () => void
}
export function destinations(app: Desktop, input: string, scope: Scope, projectId: string) {
  const query = input.trim().toLowerCase()
  const matches = (text: string) =>
    query.split(/\s+/).every((part) => text.toLowerCase().includes(part))
  const tabs: Destination[] = []
  const spaces: Destination[] = []
  const actions: Destination[] = []
  const projects = new Map(app.catalog.projects().map((p) => [p.id, p]))
  for (const tree of app.catalog.worktrees()) {
    const project = projects.get(tree.repoId)
    if (!project || tree.isArchived || (projectId && tree.repoId !== projectId)) {
      continue
    }
    const name = label(tree)
    const branch = tree.branch.replace(/^refs\/heads\//, '')
    const search = `${name} ${branch} ${project.displayName} ${query.includes('/') ? tree.path : ''}`
    const time = app.catalog.visited()[tree.id] || tree.lastActivityAt || project.addedAt
    const current = app.workspace() === tree.id
    if (
      (scope === 'All' || scope === 'Workspaces') &&
      (query || !current || scope === 'Workspaces') &&
      matches(search)
    ) {
      spaces.push({
        title: name,
        section: query ? 'Workspaces' : 'Recent Workspaces',
        project: project.displayName,
        branch: branch !== name ? branch : undefined,
        time,
        open: () => app.select(tree.id)
      })
    }
    const layout = app.dock.layoutFor(tree.id)
    if (!layout || (scope !== 'All' && scope !== 'Chats & Terminals')) {
      continue
    }
    for (const tab of layout.tabs) {
      const group = layout.groups.find((g) => g.tabIds.includes(tab.id))
      if (!group || (tab.kind !== 'terminal' && tab.kind !== 'agent-session')) {
        continue
      }
      const chat = tab.kind === 'agent-session' || tab.viewMode === 'chat'
      const title =
        tab.customTitle ||
        tab.generatedTitle ||
        tab.agentSessionAgent ||
        tab.terminal?.panes.find((p) => p.title)?.title ||
        tree.path.split('/').pop() ||
        'Terminal'
      if (
        !query &&
        current &&
        app.dock.group() === group.id &&
        app.dock.selected(group.id) === tab.id
      ) {
        continue
      }
      if (matches(`${title} ${chat ? 'Chat' : 'Terminal'} ${search}`)) {
        tabs.push({
          title,
          section: query ? 'Chats & Terminals' : 'Recent Chats & Terminals',
          project: project.displayName,
          tree: name,
          icon: chat ? 'MessageSquare' : 'SquareTerminal',
          time: Math.max(time ?? 0, tab.createdAt),
          open() {
            app.dock.focus(group.id, tab.id, tree.id)
            app.select(tree.id)
          }
        })
      }
    }
  }
  if (scope === 'Actions' || (query && scope === 'All' && !projectId)) {
    for (const item of railItems(app)) {
      if (matches(`${railNames[item]} ${tr(railNames[item])}`)) {
        actions.push({
          title: tr(railNames[item]),
          section: 'Actions',
          icon: 'Command',
          open() {
            app.surface.set(null)
            app.show(item)
          }
        })
      }
    }
    if (matches(`New workspace ${tr('New workspace')}`)) {
      const project = projects.get(projectId) ?? app.catalog.project()
      actions.push({
        title: tr('New workspace…'),
        section: 'Actions',
        icon: 'Plus',
        open: () => app.open(project ? { kind: 'tree', project } : { kind: 'add' })
      })
    }
  }
  const recent = (a: Destination, b: Destination) =>
    Number(b.title.toLowerCase() === query) - Number(a.title.toLowerCase() === query) ||
    (b.time ?? 0) - (a.time ?? 0)
  tabs.sort(recent)
  spaces.sort(recent)
  return query && spaces[0]?.title.toLowerCase() === query
    ? [...spaces, ...tabs, ...actions]
    : [...tabs, ...spaces, ...actions]
}
