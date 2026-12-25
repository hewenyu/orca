import type { Desktop } from '../shell/desktop'
import type { Panel } from '../shell/preferences'
import { newWorkspace, switchPanel } from '../shell/menus'
import { requestRemove } from '../workspaces/remove'
import { buckets } from '../workspaces/Sidebar'
import { tabActions } from './tabs'
import { bind, type Handlers } from './dispatch'

export function globalShortcuts(app: Desktop) {
  const { dock, catalog, shortcuts, prefs } = app
  const extras: Record<string, () => void> = {}
  const actions: Handlers = {
    'app.settings': () => app.showSettings('general'),
    'app.forceReload': () => {
      app.run(catalog.refresh())
      app.run(shortcuts.reload())
      dock.reload()
      app.source.refresh()
    },
    'zoom.in': () => prefs.device.adjust('zoom', prefs.device.size('zoom') + 5),
    'zoom.out': () => prefs.device.adjust('zoom', prefs.device.size('zoom') - 5),
    'zoom.reset': () => prefs.device.adjust('zoom', 100)
  }
  extras['mod+shift+,'] = () => app.showSettings('keyboard')
  if (app.section() === 'settings') {
    actions['tab.close'] = () => app.show('workspaces')
    return bind(app, actions, extras, false)
  }
  const current = () => dock.tab(dock.group())
  if (
    current()?.kind === 'terminal' &&
    !app.terminalShortcuts() &&
    app.section() === 'workspaces' &&
    !app.filesSearchVisible()
  ) {
    return
  }
  function trees() {
    const visible = buckets(app).filter((group) => !prefs.collapsed().includes(group.id))
    const natural = new Set(visible.flatMap((group) => (group.id === 'pinned' ? [] : group.items)))
    return visible.flatMap((group) =>
      group.rows
        .map((row) => row.tree)
        .filter((tree) => group.id !== 'pinned' || !natural.has(tree))
    )
  }
  function move(delta: number) {
    const items = trees()
    if (!items.length) {
      return
    }
    const at = items.findIndex((w) => w.id === catalog.activeId())
    app.select(items[((at === -1 && delta < 0 ? 0 : at) + delta + items.length) % items.length].id)
  }
  function panel(target: Panel) {
    app.section.set('workspaces')
    if (prefs.right() && prefs.panel() === target && !app.filesSearchVisible()) {
      prefs.right.set(false)
    } else {
      app.filesSearch.set(false)
      switchPanel(app, target)
    }
  }
  function toggle(name: 'hideSleeping' | 'hideChildren') {
    prefs.device.enable(name, !prefs.device.flag(name))
  }
  const jump = () => app.open({ kind: 'jump' })
  actions['worktree.palette'] = jump
  if (!shortcuts.modified('worktree.palette')) {
    extras['mod+j'] = jump
  }
  actions['worktree.navigateUp'] = () => move(-1)
  actions['worktree.navigateDown'] = () => move(1)
  actions['workspace.create'] = () => newWorkspace(app)
  actions['workspace.rename'] = () => {
    const tree = catalog.active()
    if (tree) {
      app.open({ kind: 'rename', tree })
    }
  }
  actions['workspace.delete'] = () => {
    const tree = catalog.active()
    if (tree) {
      requestRemove(app, tree)
    }
  }
  actions['sidebar.left.toggle'] = app.toggleLeft
  actions['sidebar.right.toggle'] = () => prefs.right.update((v) => !v)
  actions['sidebar.explorer.toggle'] = () => panel('files')
  actions['sidebar.checks.toggle'] = () => panel('checks')
  actions['sidebar.ports.toggle'] = () => panel('ports')
  actions['sidebar.sourceControl.toggle'] = () => panel('source')
  actions['sidebar.search.toggle'] = () => {
    app.section.set('workspaces')
    app.search()
  }
  actions['sidebar.focusWorktreeList'] = () => {
    app.show('workspaces')
    jump()
  }
  actions['sidebar.sleepingWorkspaces.toggle'] = () => toggle('hideSleeping')
  actions['sidebar.childWorkspaces.toggle'] = () => toggle('hideChildren')
  actions['sidebar.projects.toggleCollapse'] = () =>
    prefs.collapsed.update((ids) => (ids.length ? [] : buckets(app).map((g) => g.id)))
  actions['worktree.history.back'] = () => app.navigate(-1)
  actions['worktree.history.forward'] = () => app.navigate(1)
  if (app.floatingEnabled()) {
    actions['floatingTerminal.toggle'] = () => app.floating.update((v) => !v)
    actions['floatingWorkspace.maximize'] = () => app.floating.set(true)
    actions['floatingWorkspace.minimize'] = () => app.floating.set(false)
  }
  if (app.section() !== 'workspaces' || !catalog.active()) {
    return bind(app, actions, extras, false)
  }
  const tabs = tabActions(app)
  Object.assign(actions, tabs.actions)
  actions['worktree.quickOpen'] = () => app.open({ kind: 'quick' })
  actions['editor.goToSymbolInWorkspace'] = () => app.open({ kind: 'quick', query: '#' })
  if (current()?.kind === 'git-graph') {
    actions['page.search'] = () => app.search()
  }
  for (const id of ['workspace.selectByIndex', 'tab.selectByIndex'] as const) {
    for (const chord of shortcuts.keys(id)) {
      for (let digit = 1; digit <= 9; digit++) {
        const target = chord.replace(/1$/, String(digit))
        const run = () => {
          if (id === 'tab.selectByIndex') {
            tabs.select(digit - 1)
          } else {
            const tree = trees()[digit - 1]
            if (tree) {
              app.select(tree.id)
            }
          }
        }
        if (digit === 1) {
          actions[id] = run
        } else {
          extras[target] = run
        }
      }
    }
  }
  extras['ctrl+shift+tab'] = () => dock.cycle(true, prefs.device.choice('tabOrder') === 'recent')
  extras['mod+shift+right'] = () => app.run(dock.newTerminal(dock.group(), 'right'))
  extras['mod+shift+down'] = () => app.run(dock.newTerminal(dock.group(), 'down'))
  return bind(app, actions, extras, false)
}
