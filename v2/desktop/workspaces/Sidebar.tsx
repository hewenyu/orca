/* oxlint-disable react/jsx-no-undef -- If and Each are provided by NSH. */
import { age, tr } from '../i18n/language'
import { Scroll, View, computed, keymap, signal, token } from 'nsh'
import { Threads } from '../settings/experiments/Threads'
import { DEFAULT_WORKSPACE_STATUSES } from '../../../src/shared/workspace/status/workspace-status-defaults'
import { projectMenu, treeMenu, sidebarMenu } from './project-menus'
import { Menu } from 'nsh/desktop'
import { Button } from 'nsh/base'
import { Icon, Label, Row, Tool } from '../ui/controls'
import { label, type Project, type Workspace } from '../shell/catalog'
import type { Desktop, ShellProps } from '../shell/desktop'
import { sidebarProjects } from '../folders/projects'
import { primary } from '../shortcuts/dispatch'
import { newWorkspace } from '../shell/menus'

import { Badge } from './ProjectBadge'
export { Badge } from './ProjectBadge'

function WorkspaceRow(props: ShellProps & { tree: Workspace }) {
  const { app } = props
  const active = () => app.catalog.activeId() === props.tree.id
  const running = () =>
    app.sessions().some((row) => row.worktreeId === props.tree.id && row.state === 'working')
  const waiting = () => app.attention().some((row) => row.worktreeId === props.tree.id)
  const isGit = () =>
    app.catalog.projects().some((p) => p.id === props.tree.repoId && p.kind === 'git')
  return (
    <Button
      accessibilityLabel={label(props.tree)}
      testID={`workspace-${label(props.tree)}`}
      onPress={() => app.select(props.tree.id)}
      onContextMenu={(e) => app.run(Menu.popup(treeMenu(app, props.tree), e.pagePosition))}
      style={{
        height: app.settings.checked('compactWorktreeCards') ? 30 : 38,
        borderRadius: 10,
        paddingLeft: 11,
        paddingRight: 15,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: active() ? token('selected') : 'transparent'
      }}
      hoverStyle={{ backgroundColor: active() ? token('selected') : token('hover') }}
    >
      <If when={waiting() || running() || props.tree.isUnread}>
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: token(waiting() ? 'notice' : running() ? 'positive' : 'focus')
          }}
        />
      </If>
      <Label weight={props.tree.isUnread ? 600 : 400}>{label(props.tree)}</Label>
      <If when={props.tree.isMainWorktree && isGit()}>
        <Icon name="House" size={12} />
      </If>
      <If when={props.tree.isPinned}>
        <View testID={`pin-${label(props.tree)}`}>
          <Icon name="Pin" size={11} />
        </View>
      </If>
      <View class="flex-1" />
      <Label ink="subtle" size={10}>
        {age(
          app.catalog.visited()[props.tree.id] ??
            (props.tree.lastActivityAt ||
              app.catalog.projects().find((p) => p.id === props.tree.repoId)?.addedAt ||
              0),
          app.clock()
        )}
      </Label>
    </Button>
  )
}
type Bucket = { id: string; depth?: number; title: string; project?: Project; items: Workspace[] }
export function buckets(app: Desktop): Bucket[] {
  const trees = app.catalog
    .worktrees()
    .filter((w) => {
      if (w.isArchived) {
        return false
      }
      if (w.id === app.catalog.activeId() || w.isPinned) {
        return true
      }
      if (w.parentWorktreeId && app.prefs.device.flag('hideChildren')) {
        return false
      }
      if (w.isMainWorktree || !app.prefs.device.flag('hideSleeping')) {
        return true
      }
      const layout = app.dock.layoutFor(w.id)
      return (
        !app.dock.ready() ||
        !!layout?.tabs.some((t) => t.terminal?.panes.some((p) => p.terminalHandle || p.ptyId)) ||
        app
          .sessions()
          .some(
            (row) =>
              row.worktreeId === w.id &&
              ['running', 'working', 'waiting', 'blocked'].includes(String(row.state))
          )
      )
    })
    .sort((a, b) => Number(b.isPinned) - Number(a.isPinned))
  if (app.prefs.order() === 'flat') {
    return [{ id: 'flat', title: '', items: trees }]
  }
  if (app.prefs.order() === 'status') {
    const ids = [...new Set(trees.map((t) => t.workspaceStatus || 'Unassigned'))]
    return ids.map((id) => ({
      id,
      title:
        DEFAULT_WORKSPACE_STATUSES.find((status) => status.id === id)?.label ??
        id.replaceAll('-', ' '),
      items: trees.filter((t) => (t.workspaceStatus || 'Unassigned') === id)
    }))
  }
  const pinned = trees.filter((w) => w.isPinned)
  const inGroups = app.prefs.device.flag('showPinnedWorktreesInGroups')
  const projects = sidebarProjects(app.catalog.projects(), app.prefs.collapsed()).map(
    ({ project, depth }) => ({
      depth,
      id: project.id,
      project,
      title: project.displayName,
      items: trees.filter((w) => w.repoId === project.id && (!w.isPinned || inGroups))
    })
  )
  return pinned.length
    ? [{ id: 'pinned', title: tr('Pinned'), items: pinned }, ...projects]
    : projects
}
function ProjectGroup(props: ShellProps & { bucket: Bucket }) {
  const { app } = props
  const hover = signal(false)
  const isClosed = () => app.prefs.collapsed().includes(props.bucket.id)
  const toggle = () =>
    app.prefs.collapsed.update((ids) =>
      isClosed() ? ids.filter((id) => id !== props.bucket.id) : [...ids, props.bucket.id]
    )
  function menu(point?: { x: number; y: number }) {
    if (props.bucket.project) {
      app.run(Menu.popup(projectMenu(app, props.bucket.project), point))
    }
  }
  return (
    <View
      testID={`project-${props.bucket.title}`}
      style={{ marginBottom: 8, paddingLeft: Math.min(4, props.bucket.depth ?? 0) * 12 }}
    >
      <If when={props.bucket.title}>
        <View
          class="flex-row items-center"
          style={{ height: 32, paddingLeft: 6, marginBottom: 4, borderRadius: 8 }}
          onMouseEnter={() => hover.set(true)}
          onMouseLeave={() => hover.set(false)}
          onContextMenu={(e) => menu(e.pagePosition)}
          hoverStyle={{ backgroundColor: token('hover') }}
        >
          <Button
            class="flex-1 flex-row items-center"
            style={{ height: 32, gap: 6 }}
            onPress={toggle}
          >
            <If
              when={hover() || !props.bucket.project}
              else={
                <If when={props.bucket.project}>{(project) => <Badge project={project()} />}</If>
              }
            >
              <Icon name={isClosed() ? 'ChevronRight' : 'ChevronDown'} size={16} />
            </If>
            <Label weight={600}>{props.bucket.title}</Label>
          </Button>
          <If when={hover() ? props.bucket.project : undefined}>
            {(project) => (
              <View class="flex-row">
                <Tool name="Ellipsis" label={tr('Project actions')} onPress={() => menu()} />
                <If when={project().path}>
                  <Tool
                    name="Plus"
                    label={tr('Create workspace')}
                    onPress={() => app.open({ kind: 'tree', project: project() })}
                  />
                </If>
              </View>
            )}
          </If>
        </View>
      </If>
      <If when={!isClosed()}>
        <Each of={props.bucket.items} key={(tree) => tree.id}>
          {(tree) => <WorkspaceRow app={app} tree={tree()} />}
        </Each>
        <If
          when={
            !props.bucket.items.length && props.bucket.project?.path
              ? props.bucket.project
              : undefined
          }
        >
          {(project) => (
            <Row
              label={tr('New workspace')}
              icon="Plus"
              onPress={() => app.open({ kind: 'tree', project: project() })}
            />
          )}
        </If>
      </If>
    </View>
  )
}
export function Sidebar(props: ShellProps) {
  const app = props.app
  const hover = signal(false)
  const list = computed(() => buckets(app))
  return (
    <View class="flex-1 min-w-0" style={{ paddingHorizontal: 8, paddingTop: 8 }}>
      <Button
        style={{
          height: 32,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 9,
          gap: 8,
          backgroundColor: token('hover'),
          borderRadius: 8
        }}
        onPress={() => app.open({ kind: 'jump' })}
        testID="search-workspaces"
      >
        <Icon name="Search" ink="subtle" size={15} />
        <Label size={13} weight={500} ink="muted-foreground">
          {tr('Search')}
        </Label>
        <View class="flex-1" />
        <If when={primary(app, 'worktree.palette')}>
          {(key) => (
            <View class="bg-pill" style={{ paddingHorizontal: 5, borderRadius: 4 }}>
              <Label size={10} ink="muted-foreground">
                {keymap.label(key())}
              </Label>
            </View>
          )}
        </If>
      </Button>
      <If when={app.prefs.onboarding()}>
        <View
          class="flex-row items-center"
          style={{ minHeight: 34, paddingHorizontal: 9, gap: 8, marginBottom: 11 }}
        >
          <Button
            class="flex-1 flex-row items-center"
            style={{ minHeight: 30, gap: 9 }}
            onPress={() => app.open({ kind: 'onboarding' })}
          >
            <Icon name="CircleDashed" size={14} />
            <Label weight={500} ink="muted-foreground" lines={3}>
              {tr('Onboarding checklist')}
            </Label>
          </Button>
          <Button onPress={() => app.prefs.onboarding.set(false)}>
            <Label ink="muted-foreground" size={11}>
              {tr('Hide')}
            </Label>
          </Button>
        </View>
      </If>
      <View
        class="flex-row items-center"
        style={{ height: 31, paddingLeft: 8 }}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        onContextMenu={(e) => app.run(Menu.popup(sidebarMenu(app), e.pagePosition))}
      >
        <Label weight={600} ink="subtle" grow>
          {tr('Projects')}
        </Label>
        <If when={hover()}>
          <Tool
            label={tr('Workspace options')}
            name="SlidersHorizontal"
            size={13}
            onPress={() => app.run(Menu.popup(sidebarMenu(app)))}
          />
          <Tool
            label={tr('New workspace')}
            name="FolderPlus"
            size={14}
            onPress={() => newWorkspace(app)}
          />
        </If>
        <Tool
          label={tr('Add project')}
          testID="add-project"
          name="Plus"
          onPress={() => app.open({ kind: 'add' })}
        />
      </View>
      <Scroll class="flex-1" scrollbar={false}>
        <If when={app.prefs.device.flag('threads')}>
          <Threads app={app} />
        </If>
        <Each of={list()} key={(b) => b.id}>
          {(item) => <ProjectGroup app={app} bucket={item()} />}
        </Each>
      </Scroll>
    </View>
  )
}
