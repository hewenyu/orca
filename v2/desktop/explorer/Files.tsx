/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { tr } from '../i18n/language'
import { bind } from '../shortcuts/dispatch'
import {
  type ViewRef,
  Clipboard,
  Scroll,
  View,
  effect,
  signal,
  token,
  cleanup,
  computed
} from 'nsh'
import { Menu } from 'nsh/desktop'
import type { ShellProps } from '../shell/desktop'
import { Icon, Label, Tool } from '../ui/controls'
import { InlineName } from './InlineName'
import { FileIcon } from '../ui/FileIcon'
import { errorText } from '../shell/catalog'
import { GlobalSearch } from '../panes/GlobalSearch'
import { entries, openFile } from '../panes/files'
import { explorerMenu, trash, type PathItem } from './menu'
export function Files(props: ShellProps) {
  const app = props.app
  const expanded = signal<string[]>([])
  const items = signal<PathItem[]>([])
  const edit = app.entryEdit
  effect(() => {
    const request = edit()
    if (!request) {
      return
    }
    if (request.parent && !request.initial) {
      expanded.update((paths) =>
        paths.includes(request.parent) ? paths : [...paths, request.parent]
      )
    }
  })
  effect(() => app.decorations.visible.set(items().map((item) => item.path)))
  cleanup(() => app.decorations.visible.set([]))
  const message = signal('')
  const focused = signal<string>()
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
    focused.set(undefined)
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
            const request = edit()
            if (request?.workspace === workspace) {
              const target = [request.parent, request.initial].filter(Boolean).join('/')
              if (
                target &&
                (!result.some((item) => item.path === target) ||
                  (!request.initial && !open.has(target)))
              ) {
                edit.set(undefined)
              }
            }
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
  effect(() => {
    if (app.filesSearch() || edit()) {
      return
    }
    const tree = app.catalog.active()
    const row = items().find((item) => item.path === focused())
    const replay = (dir: 'undo' | 'redo') => {
      if (tree && app.fileHistory.can(tree.id, dir)) {
        app.run(app.fileHistory.replay(tree.id, dir))
      }
    }
    return bind(
      app,
      {
        'fileExplorer.toggleDotfiles': () => hidden.update((v) => !v),
        ...(tree && row
          ? {
              'fileExplorer.copyPath': () =>
                app.run(Clipboard.writeText(`${tree.path.replace(/\/$/, '')}/${row.path}`)),
              'fileExplorer.copyRelativePath': () => app.run(Clipboard.writeText(row.path)),
              'fileExplorer.delete': () => trash(app, row),
              'fileExplorer.undo': () => replay('undo'),
              'fileExplorer.redo': () => replay('redo')
            }
          : {})
      },
      {},
      false
    )
  })
  function click(item: PathItem) {
    if (item.isDirectory) {
      if (item.isSymlink) {
        app.toast(tr('Directory links are excluded from this view.'))
        return
      }
      expanded.update((paths) =>
        paths.includes(item.path) ? paths.filter((p) => p !== item.path) : [...paths, item.path]
      )
    } else {
      app.run(openFile(app, item.path, undefined, undefined, true))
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
          size={15}
          side={28}
          label={tr('Search in files')}
          testID="search-files"
          active={app.filesSearch()}
          onPress={() => (app.filesSearch() ? app.filesSearch.set(false) : app.search())}
        />
        <Tool
          name="ListCollapse"
          size={15}
          side={28}
          label={tr('Collapse all')}
          disabled={!expanded().length}
          onPress={() => {
            edit.set(undefined)
            expanded.set([])
          }}
        />
        <Tool name="RefreshCw" size={15} side={28} label={tr('Refresh')} onPress={refresh} />
        <Tool
          name="Ellipsis"
          size={12}
          side={24}
          testID="file-actions"
          label={tr('More file actions')}
          onPress={() =>
            app.run(
              Menu.popup([
                ...explorerMenu(app),
                { type: 'separator' },
                {
                  label: tr('Show hidden files'),
                  checked: hidden(),
                  onSelect: () => hidden.update((v) => !v)
                },
                { label: tr('Quick Open…'), onSelect: () => app.open({ kind: 'quick' }) }
              ])
            )
          }
        />
      </View>
      <If when={app.filesSearch()}>
        <GlobalSearch app={app} query={query} />
      </If>
      <If when={!query().trim()}>
        <If when={!edit() && message()}>
          <View class="items-center" style={{ padding: 8 }}>
            <Label size={11} lines={3} ink="muted-foreground">
              {tr(message())}
            </Label>
          </View>
        </If>
        <Scroll class="flex-1" style={{ padding: 6 }}>
          <If when={edit()?.parent === '' && !edit()?.initial ? edit() : undefined}>
            {(request) => <InlineName app={app} depth={0} edit={request()} />}
          </If>
          <Each of={items()} key={(row) => row.path}>
            {(item) => {
              let row: ViewRef | undefined
              const status = computed(() => app.decorations.get(item().path))
              const muted = computed(
                () => item().name.startsWith('.') || status()?.ink === 'git-decoration-ignored'
              )
              const current = () =>
                app.dock.tab(app.dock.group())?.entityId ===
                `${app.catalog.active()?.path.replace(/\/$/, '')}/${item().path}`
              const rename = computed(() => {
                const request = edit()
                return request?.initial === item().name &&
                  request.parent === item().path.split('/').slice(0, -1).join('/')
                  ? request
                  : undefined
              })
              return (
                <View>
                  <If when={rename()}>
                    {(request) => <InlineName app={app} depth={item().depth} edit={request()} />}
                  </If>
                  <If when={!rename()}>
                    <View
                      focusable
                      accessibilityLabel={item().name}
                      ref={(node) => {
                        row = node
                      }}
                      style={{
                        backgroundColor: current() ? token('selected') : 'transparent',
                        paddingRight: 7,
                        height: 26,
                        paddingLeft: 3 + item().depth * 14,
                        borderRadius: 6,
                        gap: 4,
                        flexDirection: 'row',
                        alignItems: 'center'
                      }}
                      hoverStyle={{ backgroundColor: token(current() ? 'selected' : 'hover') }}
                      onContextMenu={(e) =>
                        app.run(Menu.popup(explorerMenu(app, item()), e.pagePosition))
                      }
                      onFocus={() => focused.set(item().path)}
                      onBlur={() => {
                        if (focused() === item().path) {
                          focused.set(undefined)
                        }
                      }}
                      onPress={() => {
                        if (edit()) {
                          app.entryEdit.set(undefined)
                        }
                        if (item().isDirectory) {
                          row?.focus()
                          focused.set(item().path)
                        } else {
                          focused.set(undefined)
                        }
                        click(item())
                      }}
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
                      <If
                        when={item().isDirectory}
                        else={<FileIcon path={item().path} muted={muted()} />}
                      >
                        <Icon
                          name={expanded().includes(item().path) ? 'FolderOpen' : 'Folder'}
                          ink={status()?.ink ?? 'muted-foreground'}
                          size={15}
                        />
                      </If>
                      <Label
                        size={12}
                        grow
                        italic={muted()}
                        ink={status()?.ink ?? (muted() ? 'git-decoration-ignored' : 'foreground')}
                      >
                        {item().name}
                      </Label>
                      <If when={status()?.ink === 'git-decoration-ignored'}>
                        <Icon name="CircleSlash" size={12} ink="git-decoration-ignored" />
                      </If>
                      <If when={status()?.badge}>
                        <View testID={`file-state-${item().path}`}>
                          <Label size={11} weight={600} ink={status()?.ink}>
                            {status()?.badge}
                          </Label>
                        </View>
                      </If>
                    </View>
                  </If>
                  <If
                    when={edit()?.parent === item().path && !edit()?.initial ? edit() : undefined}
                  >
                    {(request) => (
                      <InlineName app={app} depth={item().depth + 1} edit={request()} />
                    )}
                  </If>
                </View>
              )
            }}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}
