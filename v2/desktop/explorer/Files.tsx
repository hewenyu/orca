/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { Scroll, View, effect, signal, token } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import type { ShellProps } from '../shell/desktop'
import { Icon, Label, Tool } from '../ui/controls'
import { errorText } from '../shell/catalog'
import { GlobalSearch } from '../panes/GlobalSearch'
import { entries, openFile } from '../panes/files'
import { explorerMenu, type PathItem } from './menu'
export function Files(props: ShellProps) {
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
          testID="file-actions"
          label="More file actions"
          onPress={() =>
            app.run(
              Menu.popup([
                ...explorerMenu(app),
                { type: 'separator' },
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
                  backgroundColor:
                    app.dock.tab(app.dock.group())?.entityId ===
                    `${app.catalog.active()?.path}/${item().path}`
                      ? token('tab-selected')
                      : undefined,
                  height: 26,
                  paddingLeft: 3 + item().depth * 14,
                  borderRadius: 6,
                  gap: 4,
                  flexDirection: 'row',
                  alignItems: 'center'
                }}
                hoverStyle={{ backgroundColor: token('hover') }}
                onContextMenu={(e) =>
                  app.run(Menu.popup(explorerMenu(app, item()), e.pagePosition))
                }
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
