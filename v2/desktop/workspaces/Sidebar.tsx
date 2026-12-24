/* oxlint-disable react/jsx-no-undef -- If and Each are provided by NSH. */
import { Scroll, Text, View, computed, keymap, signal, token } from 'nsh'
import { DEFAULT_WORKSPACE_STATUSES } from '../../../src/shared/workspace/status/workspace-status-defaults'
import { Menu, type MenuItem } from 'nsh/desktop'
import { Button } from 'nsh/base'
import { Geist, Icon, Label, Row, Tool } from '../ui/controls'
import { age, label, type Project, type Workspace } from '../shell/catalog'
import type { Desktop, ShellProps } from '../shell/desktop'
import { newWorkspace } from '../shell/menus'

function treeMenu(app: Desktop, tree: Workspace): MenuItem[] {
  const edit = (patch: Record<string, unknown>) => app.run(app.editTree(tree, patch))
  return [
    { label: 'Open workspace', onSelect: () => app.select(tree.id) },
    { label: 'Rename…', onSelect: () => app.open({ kind: 'rename', tree }) },
    {
      label: tree.isPinned ? 'Unpin workspace' : 'Pin workspace',
      onSelect: () => edit({ isPinned: !tree.isPinned })
    },
    {
      label: tree.isUnread ? 'Mark as read' : 'Mark as unread',
      onSelect: () => edit({ isUnread: !tree.isUnread, acknowledgeAttention: !!tree.isUnread })
    },
    {
      label: 'Set status',
      submenu: DEFAULT_WORKSPACE_STATUSES.map((status) => ({
        label: status.label,
        checked: tree.workspaceStatus === status.id,
        onSelect: () => edit({ workspaceStatus: status.id })
      }))
    },
    { type: 'separator' },
    {
      label: 'Show in file manager',
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: tree.path }))
    },
    {
      label: 'Open in external editor',
      onSelect: () => app.run(app.client.call('shell.openInExternalEditor', { path: tree.path }))
    }
  ]
}
function projectMenu(app: Desktop, project: Project): MenuItem[] {
  return [
    {
      label: project.kind === 'git' ? 'New worktree…' : 'New workspace…',
      onSelect: () => app.open({ kind: 'tree', project })
    },
    {
      label: 'Show in file manager',
      onSelect: () => app.run(app.client.call('shell.openInFileManager', { path: project.path }))
    },
    { label: 'Refresh', onSelect: () => app.run(app.catalog.refresh()) },
    { type: 'separator' },
    {
      label: 'Remove from sidebar…',
      onSelect: () =>
        app.open({
          kind: 'confirm',
          title: 'Remove project?',
          description: `Remove ${project.displayName} and its workspaces from Sunshine? The project folder stays on disk.`,
          action: 'Remove',
          async run() {
            await app.client.call('repo.rm', { repo: `id:${project.id}` })
            await app.catalog.refresh()
          }
        })
    }
  ]
}
function sidebarMenu(app: Desktop): MenuItem[] {
  const { prefs, catalog } = app
  return [
    {
      label: 'Group by project',
      checked: prefs.order() === 'project',
      onSelect: () => prefs.order.set('project')
    },
    {
      label: 'Group by status',
      checked: prefs.order() === 'status',
      onSelect: () => prefs.order.set('status')
    },
    {
      label: 'All workspaces',
      checked: prefs.order() === 'flat',
      onSelect: () => prefs.order.set('flat')
    },
    { type: 'separator' },
    {
      label: 'Collapse all projects',
      onSelect: () => prefs.collapsed.set(catalog.projects().map((p) => p.id))
    },
    { label: 'Expand all projects', onSelect: () => prefs.collapsed.set([]) },
    {
      label: 'Onboarding checklist',
      checked: prefs.onboarding(),
      onSelect: () => prefs.onboarding.update((v) => !v)
    }
  ]
}

export function Badge(props: { project: Project }) {
  return (
    <If
      when={props.project.repoIcon?.name === 'House' || props.project.kind === 'folder'}
      else={
        <View
          class="justify-center items-center"
          style={{ height: 16, width: 16, borderRadius: 4, backgroundColor: token('badge') }}
        >
          <Text
            style={{
              fontFamily: Geist,
              fontSize: 9,
              fontWeight: 600,
              color: token('badge-foreground')
            }}
          >
            {props.project.displayName.slice(0, 2).toUpperCase()}
          </Text>
        </View>
      }
    >
      <View class="justify-center items-center" style={{ width: 16 }}>
        <Icon name={props.project.repoIcon?.name === 'House' ? 'House' : 'Folder'} size={14} />
      </View>
    </If>
  )
}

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
        height: 38,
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
type Bucket = { id: string; title: string; project?: Project; items: Workspace[] }
function buckets(app: Desktop): Bucket[] {
  const trees = app.catalog
    .worktrees()
    .filter((w) => !w.isArchived)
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
  return app.catalog.projects().map((project) => ({
    id: project.id,
    project,
    title: project.displayName,
    items: trees.filter((w) => w.repoId === project.id)
  }))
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
    <View style={{ marginBottom: 8 }}>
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
                <Tool name="Ellipsis" label="Project actions" onPress={() => menu()} />
                <Tool
                  name="Plus"
                  label="Create workspace"
                  onPress={() => app.open({ kind: 'tree', project: project() })}
                />
              </View>
            )}
          </If>
        </View>
      </If>
      <If when={!isClosed()}>
        <Each of={props.bucket.items} key={(tree) => tree.id}>
          {(tree) => <WorkspaceRow app={app} tree={tree()} />}
        </Each>
        <If when={!props.bucket.items.length ? props.bucket.project : undefined}>
          {(project) => (
            <Row
              label="New workspace"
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
          Search
        </Label>
        <View class="flex-1" />
        <View class="bg-pill" style={{ paddingHorizontal: 5, borderRadius: 4 }}>
          <Label size={10} ink="muted-foreground">
            {keymap.label('mod+k')}
          </Label>
        </View>
      </Button>
      <If when={app.prefs.onboarding()}>
        <View
          class="flex-row items-center"
          style={{ height: 34, paddingHorizontal: 9, gap: 8, marginBottom: 11 }}
        >
          <Button
            class="flex-1 flex-row items-center"
            style={{ height: 30, gap: 9 }}
            onPress={() => app.open({ kind: 'onboarding' })}
          >
            <Icon name="CircleDashed" size={14} />
            <Label weight={500} ink="muted-foreground">
              Onboarding checklist
            </Label>
          </Button>
          <Button onPress={() => app.prefs.onboarding.set(false)}>
            <Label ink="muted-foreground" size={11}>
              Hide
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
          Projects
        </Label>
        <If when={hover()}>
          <Tool
            label="Workspace options"
            name="SlidersHorizontal"
            size={13}
            onPress={() => app.run(Menu.popup(sidebarMenu(app)))}
          />
          <Tool
            label="New workspace"
            name="FolderPlus"
            size={14}
            onPress={() => newWorkspace(app)}
          />
        </If>
        <Tool
          label="Add project"
          testID="add-project"
          name="Plus"
          onPress={() => app.open({ kind: 'add' })}
        />
      </View>
      <Scroll class="flex-1" scrollbar={false}>
        <Each of={list()} key={(b) => b.id}>
          {(item) => <ProjectGroup app={app} bucket={item()} />}
        </Each>
      </Scroll>
    </View>
  )
}
