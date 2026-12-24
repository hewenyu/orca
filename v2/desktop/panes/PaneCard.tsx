/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { View, signal, effect, computed, platform } from 'nsh'
import { Terminal, type TerminalRef } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { PublishedPane } from '../../../src/shared/workspace-layout/published-layout/workspace-layout-published'
import { Action, Icon, Label, Tool } from '../ui/controls'
import type { Desktop, ShellProps } from '../shell/desktop'
import { terminalShortcut } from '../shell/menus'
import type { Tab } from './layout'

export function tabName(app: Desktop, tab: Tab) {
  if (tab.customTitle || tab.generatedTitle) {
    return tab.customTitle || tab.generatedTitle || ''
  }
  if (tab.kind === 'terminal') {
    if (app.floating()) {
      return 'Floating workspace'
    }
    return app.catalog.active()?.path.split('/').pop() || tab.terminal?.defaultTitle || 'Terminal'
  }
  if (tab.editorView) {
    const { view, file } = tab.editorView
    if (view.mode === 'git-graph') {
      return 'Git Graph'
    }
    if (view.mode === 'diff') {
      return view.commitCompare?.subject || `${file.relativePath.split('/').pop()} (diff)`
    }
    return file.relativePath.split('/').pop() || tab.kind
  }
  if (tab.kind === 'agent-session') {
    return tab.agentSessionAgent || 'Chat'
  }
  return (
    app.dock
      .layout()
      ?.editorFiles.find((f) => f.filePath === tab.entityId)
      ?.relativePath?.split('/')
      .pop() ||
    tab.entityId.split('/').pop() ||
    tab.kind
  )
}

function Console(props: ShellProps & { handle: string; active: boolean }) {
  const app = props.app
  const ref = signal<TerminalRef>()
  const failure = signal('')
  const active = computed(
    () =>
      props.active &&
      !app.surface() &&
      !(app.filesSearch() && app.prefs.panel() === 'files' && app.prefs.right())
  )
  effect(() => {
    const node = ref()
    if (active() && node) {
      node.focus()
    }
  })
  let sink: ReturnType<Desktop['connect']> | undefined
  let size: { cols: number; rows: number } | undefined
  effect(() => {
    const node = ref()
    const handle = props.handle
    if (!node || !handle) {
      return
    }
    failure.set('')
    const target = app.connect(handle, node, (error) => failure.set(error.message))
    sink = target
    if (size) {
      target.resize(size)
    }
    return () => {
      target.detach()
      sink = undefined
    }
  })
  return (
    <View class="flex-1 min-h-0">
      <Terminal
        testID="terminal"
        accessibilityLabel="Terminal"
        class="flex-1 bg-terminal"
        ref={(node) => ref.set(node)}
        fontSize={14}
        lineHeight={18}
        scrollback={10000}
        onData={(e) => {
          if (!terminalShortcut(app, e.data)) {
            sink?.input(e.data)
          }
        }}
        onResize={(e) => {
          size = e
          sink?.resize(e)
        }}
      />
      <If when={failure()}>
        <Label ink="destructive">{failure()}</Label>
      </If>
    </View>
  )
}

export function PaneCard(props: ShellProps & { tab: Tab; pane: PublishedPane; group: string }) {
  const app = props.app
  const dock = app.dock
  const active = computed(
    () =>
      dock.group() === props.group &&
      dock.selected(props.group) === props.tab.id &&
      dock.focused(props.tab) === props.pane.leafId
  )
  const name = () => props.pane.title || tabName(app, props.tab)
  const split = (direction: 'horizontal' | 'vertical') =>
    app.run(dock.splitPane(props.tab.id, props.pane.leafId, direction))
  const rename = () =>
    app.open({
      kind: 'title',
      title: 'Rename pane',
      initial: name(),
      save: (text) =>
        dock.command('renamePane', {
          tabId: props.tab.id,
          leafId: props.pane.leafId,
          title: text || null
        })
    })
  const close = () => app.run(dock.closePane(props.tab, props.pane.leafId))
  const menu = (): MenuItem[] => [
    { label: 'Rename pane…', onSelect: rename },
    { label: 'Split right', onSelect: () => split('vertical') },
    { label: 'Split down', onSelect: () => split('horizontal') },
    { type: 'separator' },
    ...(platform.os === 'linux'
      ? [
          {
            label: 'Use desktop shortcuts in terminal',
            checked: app.terminalShortcuts(),
            onSelect: () => app.terminalShortcuts.update((v) => !v)
          }
        ]
      : []),
    { label: 'Close pane', onSelect: close }
  ]
  return (
    <View
      class="flex-1 min-h-0 bg-terminal"
      testID={active() ? 'focused-pane' : 'pane'}
      onPressDown={() => dock.focus(props.group, props.tab.id, app.workspace(), props.pane.leafId)}
    >
      <View
        class="flex-row items-center"
        style={{ height: 24, paddingLeft: 5, paddingRight: 8 }}
        onContextMenu={(e) => app.run(Menu.popup(menu(), e.pagePosition))}
      >
        <View class="flex-row items-center flex-1" style={{ gap: 5 }} onPress={rename}>
          <Icon name="SquareTerminal" size={12} ink="foreground" />
          <Label ink="muted-foreground" weight={500} size={11}>
            {name()}
          </Label>
        </View>
        <Tool
          name="Rows2"
          side={24}
          size={11}
          label="Split terminal right"
          testID="split-terminal"
          onPress={() => split('vertical')}
        />
        <Tool name="X" side={24} size={11} label="Close pane" onPress={close} />
      </View>
      <View class="flex-1 min-h-0" style={{ paddingLeft: 5, paddingTop: 0, paddingRight: 4 }}>
        <If
          when={props.pane.terminalHandle && props.pane.ptyId}
          else={
            <View class="flex-1 justify-center items-center gap-3">
              <If when={props.pane.status !== 'starting'}>
                <Label ink="muted-foreground">
                  {props.pane.statusReason || props.pane.status || 'Terminal'}
                </Label>
                <Action
                  label="Start terminal"
                  onPress={() => app.run(dock.startPane(props.tab.id, props.pane.leafId))}
                />
              </If>
            </View>
          }
        >
          <Console app={app} active={active()} handle={props.pane.terminalHandle ?? ''} />
        </If>
      </View>
    </View>
  )
}
