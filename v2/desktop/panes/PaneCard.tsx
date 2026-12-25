/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { tr } from '../i18n/language'
import { terminalActions } from '../shortcuts/terminal'
import { View, signal, computed, platform, effect } from 'nsh'
import { terminalAppearance } from '../console/appearance'
import { readable, tint } from '../ui/surfaces'
import { Console, type ConsoleActions } from '../console/Console'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { PublishedPane } from '../../../src/shared/workspace-layout/published-layout/workspace-layout-published'
import { Action, Icon, Label, Tool } from '../ui/controls'
import type { Desktop, ShellProps } from '../shell/desktop'
import { parsePaneKey } from '../../../src/shared/workspace-layout/stable-pane-id'
import { requestCloseTab } from './close'
import { WorkerBanner } from '../console/WorkerBanner'
import { openCommands } from '../console/commands'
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
      return tr('Floating workspace')
    }
    return (
      app.catalog.active()?.path.split('/').pop() || tab.terminal?.defaultTitle || tr('Terminal')
    )
  }
  if (tab.editorView) {
    const { view, file } = tab.editorView
    if (view.mode === 'git-graph') {
      return tr('Git Graph')
    }
    if (view.mode === 'diff') {
      return (
        view.commitCompare?.subject ||
        tr('{{path}} (diff)', {
          path:
            view.diffSource === 'combined-uncommitted'
              ? tr(file.relativePath)
              : (file.relativePath.split('/').pop() ?? file.relativePath)
        })
      )
    }
    return file.relativePath.split('/').pop() || tab.kind
  }
  if (tab.kind === 'agent-session') {
    return isSupportedPersonalTuiAgent(tab.agentSessionAgent)
      ? tr('{{agent}} Chat', { agent: agentNames[tab.agentSessionAgent] })
      : tr('Chat')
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

export function PaneCard(props: ShellProps & { tab: Tab; pane: PublishedPane; group: string }) {
  const app = props.app
  const dock = app.dock
  const colors = terminalAppearance(app)
  const ink = () =>
    readable(tint(colors().foreground, colors().background, 76), colors().background)
  const active = computed(
    () =>
      dock.group() === props.group &&
      dock.selected(props.group) === props.tab.id &&
      dock.focused(props.tab) === props.pane.leafId
  )
  let woke = ''
  effect(() => {
    const pane = props.pane
    if (pane.status !== 'sleeping') {
      woke = ''
      return
    }
    const id = app.workspace()
    const key = `${id}:${props.tab.id}:${pane.leafId}`
    if (
      id &&
      woke !== key &&
      dock.selected(props.group) === props.tab.id &&
      dock.layout()?.tabs.some((t) => t.id === props.tab.id)
    ) {
      woke = key
      app.run(dock.startPane(props.tab.id, pane.leafId, id))
    }
  })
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
      title: tr('Rename pane'),
      initial: name(),
      save: (text) =>
        dock.command('renamePane', {
          tabId: props.tab.id,
          leafId: props.pane.leafId,
          title: text || null
        })
    })
  const close = () => requestCloseTab(app, props.tab.id, props.pane.leafId)
  effect(() => {
    if (active() && !app.naming() && !app.filesSearchVisible()) {
      return terminalActions(app, {
        group: props.group,
        tab: props.tab,
        leaf: props.pane.leafId,
        active: actions(),
        quick,
        close,
        rename,
        split
      })
    }
  })
  const menu = (): MenuItem[] => [
    ...(props.tab.terminal && props.tab.terminal.panes.length > 1
      ? [
          {
            label: dock.expanded() === props.tab.id ? tr('Restore panes') : tr('Expand pane'),
            onSelect: () => dock.expanded.update((id) => (id === props.tab.id ? '' : props.tab.id))
          },
          {
            label: tr('Equalize pane sizes'),
            onSelect: () => app.command('equalizePanes', { tabId: props.tab.id })
          }
        ]
      : []),
    { label: tr('Rename pane…'), onSelect: rename },
    { label: tr('Find in terminal…'), disabled: !actions(), onSelect: () => actions()?.find() },
    { label: tr('Quick Commands…'), onSelect: quick },
    { label: tr('Split right'), onSelect: () => split('vertical') },
    { label: tr('Split down'), onSelect: () => split('horizontal') },
    { type: 'separator' },
    ...(platform.os === 'linux'
      ? [
          {
            label: tr('Use desktop shortcuts in terminal'),
            checked: app.terminalShortcuts(),
            onSelect: () => app.prefs.device.enable('appShortcuts', !app.terminalShortcuts())
          }
        ]
      : []),
    { label: tr('Close pane'), onSelect: close }
  ]
  return (
    <View
      class="flex-1 min-h-0"
      style={{ backgroundColor: colors().background }}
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
          <Icon name="SquareTerminal" size={12} color={ink()} />
          <Label color={ink()} weight={500} size={11}>
            {name()}
          </Label>
        </View>
        <If when={hover()}>
          <Tool
            color={ink()}
            name="Search"
            side={23}
            size={12}
            testID="terminal-search"
            label={tr('Find in terminal')}
            disabled={!actions()}
            onPress={() => actions()?.find()}
          />
          <Tool
            color={ink()}
            name="Zap"
            side={23}
            size={12}
            testID="terminal-commands"
            label={tr('Quick Commands')}
            onPress={quick}
          />
        </If>
        <Tool
          color={ink()}
          name="Rows2"
          side={24}
          size={11}
          label={tr('Split terminal right')}
          testID="split-terminal"
          onPress={() => split('vertical')}
        />
        <Tool color={ink()} name="X" side={24} size={11} label={tr('Close pane')} onPress={close} />
      </View>
      <If when={worker()}>{(subject) => <WorkerBanner app={app} subject={subject()} />}</If>
      <View class="flex-1 min-h-0" style={{ paddingLeft: 5, paddingTop: 0, paddingRight: 4 }}>
        <If
          when={props.pane.status !== 'sleeping' && props.pane.terminalHandle && props.pane.ptyId}
          else={
            <View class="flex-1 justify-center items-center gap-3">
              <If when={props.pane.status !== 'starting'}>
                <Label color={ink()}>
                  {props.pane.statusReason || props.pane.status || 'Terminal'}
                </Label>
                <Action
                  label={
                    props.pane.status === 'sleeping' ? tr('Resume session') : tr('Start terminal')
                  }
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
