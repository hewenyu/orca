/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { Scroll, View, computed, effect, signal, token } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import type { Panel } from '../shell/preferences'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { Icon, Label, Row, Tool, type Glyph } from '../ui/controls'
import { errorText } from '../shell/catalog'
import { RightTitle } from '../shell/Rail'
import { GlobalSearch } from './GlobalSearch'
import { entries, openFile, type Entry } from './files'

const names: Record<Panel, string> = {
  files: 'Files',
  agents: 'Agents',
  source: 'Source Control',
  checks: 'Checks',
  vault: 'AI Vault',
  folders: 'Folder Worktrees',
  ports: 'Ports'
}
const icons: Record<Panel, Glyph> = {
  files: 'Files',
  agents: 'LayoutGrid',
  source: 'GitBranch',
  checks: 'ListChecks',
  vault: 'History',
  folders: 'FolderGit2',
  ports: 'Plug'
}
type PathItem = Entry & { path: string; depth: number }
function Files(props: ShellProps) {
  const app = props.app
  const expanded = signal<string[]>([])
  const items = signal<PathItem[]>([])
  const message = signal('')
  const hidden = signal(false)
  const query = signal('')
  effect(() => {
    if (!app.filesSearch()) {
      query.set('')
    }
  })
  const version = app.filesVersion
  const refresh = () => version.update((n) => n + 1)
  const id = app.catalog.activeId
  effect(() => {
    id()
    expanded.set([])
    items.set([])
  })
  effect(() => {
    const workspace = id()
    const open = new Set(expanded())
    const hide = !hidden()
    version()
    const controller = new AbortController()
    async function load(path: string, depth: number): Promise<PathItem[]> {
      const result = await app.client.call(
        'files.readDir',
        { worktree: `id:${workspace}`, relativePath: path },
        30000,
        controller.signal
      )
      const resultRows: PathItem[] = []
      const children = entries(result).filter(
        (e) => e.name !== '.git' && (!hide || !e.name.startsWith('.'))
      )
      children.sort(
        (a, b) =>
          Number(b.isDirectory) - Number(a.isDirectory) ||
          a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      )
      for (const entry of children) {
        const next = path ? `${path}/${entry.name}` : entry.name
        resultRows.push({ ...entry, path: next, depth })
        if (entry.isDirectory && open.has(next) && !entry.isSymlink) {
          resultRows.push(...(await load(next, depth + 1)))
        }
      }
      return resultRows
    }
    if (workspace) {
      void load('', 0)
        .then((result) => {
          if (!controller.signal.aborted) {
            items.set(result)
            message.set(result.length ? '' : 'No files in this workspace')
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            message.set(errorText(error))
          }
        })
    }
    return () => controller.abort()
  })
  function click(item: PathItem) {
    if (item.isDirectory) {
      if (item.isSymlink) {
        app.toast('Directory links are excluded from this view.')
        return
      }
      expanded.update((paths) =>
        paths.includes(item.path) ? paths.filter((p) => p !== item.path) : [...paths, item.path]
      )
    } else {
      app.run(openFile(app, item.path))
    }
  }
  return (
    <View class="flex-1 min-h-0">
      <View class="flex-row items-center" style={{ height: 28, paddingHorizontal: 8 }}>
        <Label size={12} weight={500} grow>
          {app.catalog.project()?.displayName ?? 'Files'}
        </Label>
        <Tool
          name="Search"
          size={12}
          side={30}
          label="Search in files"
          testID="search-files"
          active={app.filesSearch()}
          onPress={() => (app.filesSearch() ? app.filesSearch.set(false) : app.search())}
        />
        <Tool
          name="ListCollapse"
          size={12}
          side={30}
          label="Collapse all"
          disabled={!expanded().length}
          onPress={() => expanded.set([])}
        />
        <Tool name="RefreshCw" size={12} side={30} label="Refresh" onPress={refresh} />
        <Tool
          name="Ellipsis"
          size={12}
          side={24}
          label="More file actions"
          onPress={() =>
            app.run(
              Menu.popup([
                {
                  label: 'Show hidden files',
                  checked: hidden(),
                  onSelect: () => hidden.update((v) => !v)
                },
                { label: 'Quick Open…', onSelect: () => app.open({ kind: 'quick' }) }
              ])
            )
          }
        />
      </View>
      <If when={app.filesSearch()}>
        <GlobalSearch app={app} query={query} />
      </If>
      <If when={!query().trim()}>
        <If when={message()}>
          <View class="items-center" style={{ padding: 8 }}>
            <Label size={11} lines={3} ink="muted-foreground">
              {message()}
            </Label>
          </View>
        </If>
        <Scroll class="flex-1" style={{ padding: 6 }}>
          <Each of={items()} key={(row) => row.path}>
            {(item) => (
              <Button
                style={{
                  height: 26,
                  paddingLeft: 3 + item().depth * 14,
                  borderRadius: 6,
                  gap: 4,
                  flexDirection: 'row',
                  alignItems: 'center'
                }}
                hoverStyle={{ backgroundColor: token('hover') }}
                onPress={() => click(item())}
                testID={`file-${item().path}`}
              >
                <View style={{ width: 11 }}>
                  <If when={item().isDirectory}>
                    <Icon
                      name={expanded().includes(item().path) ? 'ChevronDown' : 'ChevronRight'}
                      size={11}
                    />
                  </If>
                </View>
                <Icon
                  name={
                    item().isDirectory
                      ? 'Folder'
                      : item().name.endsWith('.md')
                        ? 'FileText'
                        : 'FileCode'
                  }
                  size={12}
                />
                <Label size={12}>{item().name}</Label>
              </Button>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}
export function Inspector(props: ShellProps) {
  const app = props.app
  const list = computed<Panel[]>(() =>
    app.git() ? ['files', 'agents', 'source', 'checks'] : ['files', 'agents']
  )
  const current = computed(() =>
    !app.git() && ['source', 'checks'].includes(app.prefs.panel()) ? 'files' : app.prefs.panel()
  )
  const others: Panel[] = ['vault', 'folders', 'ports']
  return (
    <View class="flex-1 bg-panel" testID="inspector">
      <View class="bg-chrome">
        <RightTitle app={app} />
      </View>
      <View
        class="flex-row items-center"
        style={{
          height: 40,
          gap: 8,
          paddingHorizontal: 12,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
        testID="inspector-panels"
        onContextMenu={(e) =>
          app.run(
            Menu.popup(
              others.map((id) => ({ label: names[id], onSelect: () => switchPanel(app, id) })),
              e.pagePosition
            )
          )
        }
      >
        <Each of={list()}>
          {(id) => (
            <Tool
              label={names[id()]}
              testID={`panel-${id()}`}
              name={icons[id()]}
              side={28}
              active={id() === current()}
              onPress={() => switchPanel(app, id())}
            />
          )}
        </Each>
        <If when={others.includes(current())}>
          <Tool
            label={names[current()]}
            name={icons[current()]}
            active
            side={28}
            onPress={() => switchPanel(app, 'files')}
          />
        </If>
      </View>
      <If
        when={current() === 'files'}
        else={
          <Scroll class="flex-1" style={{ padding: 10 }}>
            <Label weight={600}>{names[current()]}</Label>
            <If when={current() === 'ports'}>
              <Row
                label="Refresh ports"
                icon="RefreshCw"
                onPress={() => app.run(app.loadPorts())}
              />
              <If when={!app.ports().length}>
                <Label size={12} ink="muted-foreground">
                  No workspace ports
                </Label>
              </If>
              <Each of={app.ports()}>
                {(port) => (
                  <Label>{`${String(port().processName ?? 'Process')} · ${String(port().port)}`}</Label>
                )}
              </Each>
            </If>
            <If when={current() === 'agents'}>
              <If when={!app.sessions().length}>
                <Label size={12} ink="muted-foreground">
                  No active agents
                </Label>
              </If>
              <Each of={app.sessions()}>
                {(value) => <Label>{String(value().agentType ?? value().state ?? 'Agent')}</Label>}
              </Each>
            </If>
            <If when={current() === 'folders'}>
              <Each of={app.catalog.worktrees()} key={(w) => w.id}>
                {(tree) => (
                  <Row
                    label={tree().displayName}
                    icon="Folder"
                    onPress={() => app.select(tree().id)}
                  />
                )}
              </Each>
            </If>
          </Scroll>
        }
      >
        <Files app={app} />
      </If>
    </View>
  )
}
