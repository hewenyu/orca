/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { View, signal, effect, computed, platform, keymap, cleanup, type Signal } from 'nsh'
import { Terminal, type TerminalRef } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { PublishedPane } from '../../../src/shared/workspace-layout/published-layout/workspace-layout-published'
import { Action, Icon, Label, Tool } from '../ui/controls'
import type { Desktop, ShellProps } from '../shell/desktop'
import { parsePaneKey } from '../../../src/shared/workspace-layout/stable-pane-id'
import { Find } from '../console/Find'
import { WorkerBanner } from '../console/WorkerBanner'
import { openCommands } from '../console/commands'
import { terminalShortcut } from '../shell/menus'
import { agentNames } from '../workspaces/agents'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import type { Tab } from './layout'

export function tabName(app: Desktop, tab: Tab) {
  if (tab.customTitle || tab.generatedTitle) {
    return tab.customTitle || tab.generatedTitle || ''
  }
  if (tab.kind === 'terminal') {
    if (tab.quickCommandLabel) {
      return tab.quickCommandLabel
    }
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
    return isSupportedPersonalTuiAgent(tab.agentSessionAgent)
      ? `${agentNames[tab.agentSessionAgent]} Chat`
      : 'Chat'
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

type ConsoleActions = { find: () => void; insert: (text: string) => void }
function Console(
  props: ShellProps & {
    handle: string
    active: boolean
    actions: Signal<ConsoleActions | undefined>
  }
) {
  const app = props.app
  const ref = signal<TerminalRef>()
  const failure = signal('')
  const searching = signal(false)
  const find = () => searching.set(true)
  const close = () => {
    searching.set(false)
    ref()?.focus()
  }
  const fontSize = 14
  const lineHeight = 18
  const active = computed(
    () =>
      props.active &&
      !app.surface() &&
      !app.documents.exiting() &&
      !(app.filesSearch() && app.prefs.panel() === 'files' && app.prefs.right())
  )
  effect(() => {
    const node = ref()
    if (active() && !searching() && node) {
      node.focus()
    }
  })
  effect(() => {
    if (active() && app.terminalShortcuts() && !searching()) {
      return keymap.bind('mod+f', find, { when: 'always' })
    }
  })
  cleanup(() => props.actions.set(undefined))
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
    searching.set(false)
    props.actions.set({
      find,
      insert(text) {
        if (sink !== target || props.handle !== handle || failure() || !props.active) {
          throw new Error('The target terminal changed. Select the intended pane and try again.')
        }
        target.input(text)
      }
    })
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
        fontSize={fontSize}
        lineHeight={lineHeight}
        scrollback={app.scrollback()}
        onData={(e) => {
          if (e.data === '\x06' && active() && app.terminalShortcuts()) {
            find()
            return
          }
          if (!terminalShortcut(app, e.data)) {
            sink?.input(e.data)
          }
        }}
        onResize={(e) => {
          size = e
          sink?.resize(e)
        }}
      />
      <If when={searching() ? ref() : undefined}>
        {(terminal) => (
          <Find
            terminal={terminal()}
            active={active()}
            close={close}
            fontSize={fontSize}
            lineHeight={lineHeight}
          />
        )}
      </If>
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
  const actions = signal<ConsoleActions>()
  const hover = signal(false)
  const name = () => props.pane.title || tabName(app, props.tab)
  function quick() {
    dock.focus(props.group, props.tab.id, app.workspace(), props.pane.leafId)
    openCommands(app, props.group, actions()?.insert)
  }
  const worker = computed(() => {
    const paneKey = `${props.tab.id}:${props.pane.leafId}`
    return parsePaneKey(paneKey) ? { paneKey } : undefined
  })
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
    { label: 'Find in terminal…', disabled: !actions(), onSelect: () => actions()?.find() },
    { label: 'Quick Commands…', onSelect: quick },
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
        testID={active() ? 'terminal-header' : 'other-header'}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        onContextMenu={(e) => app.run(Menu.popup(menu(), e.pagePosition))}
      >
        <View class="flex-row items-center flex-1" style={{ gap: 5 }} onPress={rename}>
          <Icon name="SquareTerminal" size={12} ink="foreground" />
          <Label ink="muted-foreground" weight={500} size={11}>
            {name()}
          </Label>
        </View>
        <If when={hover()}>
          <Tool
            name="Search"
            side={23}
            size={12}
            testID="terminal-search"
            label="Find in terminal"
            disabled={!actions()}
            onPress={() => actions()?.find()}
          />
          <Tool
            name="Zap"
            side={23}
            size={12}
            testID="terminal-commands"
            label="Quick Commands"
            onPress={quick}
          />
        </If>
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
      <If when={worker()}>{(subject) => <WorkerBanner app={app} subject={subject()} />}</If>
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
                  onPress={() =>
                    app.run(
                      dock.startPane(
                        props.tab.id,
                        props.pane.leafId,
                        app.workspace(),
                        props.pane.status === 'exited'
                      )
                    )
                  }
                />
              </If>
            </View>
          }
        >
          <Console
            app={app}
            actions={actions}
            active={active()}
            handle={props.pane.terminalHandle ?? ''}
          />
        </If>
      </View>
    </View>
  )
}
