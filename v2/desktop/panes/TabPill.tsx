/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { View, computed, effect, signal, token, type ViewRef } from 'nsh'
import { Menu } from 'nsh/desktop'
import { luminance, hexToRgb } from '../../../src/shared/color/rgba-contrast'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import { AgentMark } from '../ui/AgentMark'
import { Icon, Label, Tool } from '../ui/controls'
import { FileIcon } from '../ui/FileIcon'
import { readable, tint } from '../ui/surfaces'
import { tr } from '../i18n/language'
import type { Desktop, ShellProps } from '../shell/desktop'
import { groupMenu } from './group-menu'
import { tabName } from './PaneCard'
import { requestCloseTab } from './close'
import type { Tab } from './layout'

export function tabColors(background: string, foreground: string) {
  const light = luminance(hexToRgb(background)) > 0.18
  const ink = readable(foreground, background)
  const active = tint(ink, background, light ? 14 : 20)
  return {
    background,
    ink,
    active,
    soft: tint(
      active,
      light ? tint('#000000', background, 4) : tint(background, token('background'), 55),
      light ? 35 : 30
    ),
    hover: tint(ink, background, light ? 5 : 6)
  }
}

function tabAgent(app: Desktop, tab: Tab) {
  if (tab.kind === 'agent-session') {
    return tab.agentSessionAgent
  }
  const leaf = app.dock.focused(tab)
  const pane = tab.terminal?.panes.find((p) => p.leafId === leaf)
  if (!pane) {
    return
  }
  const agent = app.liveAgents().get(`${tab.id}:${leaf}`)?.agentType
  return isSupportedPersonalTuiAgent(agent)
    ? agent
    : (pane.launchStatus?.agent ??
        (tab.terminal?.panes.length === 1 ? tab.terminal.launchAgent : undefined))
}

function filePath(app: Desktop, tab: Tab) {
  if (tab.kind === 'editor') {
    return app.dock.layout()?.editorFiles.find((f) => f.filePath === tab.entityId)?.relativePath
  }
  const view = tab.editorView?.view
  if (
    view?.mode === 'conflict-review' ||
    (view?.mode === 'diff' && !view.diffSource?.startsWith('combined-'))
  ) {
    return tab.editorView?.file.relativePath
  }
  return undefined
}

export function TabPill(
  props: ShellProps & {
    tab: Tab
    index: number
    group: string
    active: boolean
    focused: boolean
    colors: ReturnType<typeof tabColors>
  }
) {
  const { app } = props
  const hover = signal(false)
  const node = signal<ViewRef>()
  const agent = computed(() => tabAgent(app, props.tab))
  const path = computed(() => filePath(app, props.tab))
  const mark = computed(() => (path() ? app.decorations.get(path() ?? '') : undefined))
  const dirty = () =>
    app.documents.dirty().has(props.tab.entityId) ||
    app.reviews.dirty(props.tab.id) ||
    (props.tab.kind === 'agent-session' && app.drafts.dirty(props.tab.entityId))
  const title = () => tabName(app, props.tab)
  const fill = () =>
    props.active
      ? props.focused
        ? props.colors.active
        : props.colors.soft
      : hover()
        ? props.colors.hover
        : props.colors.background
  const foreground = () => readable(props.colors.ink, fill())
  const ink = () => {
    const decoration = mark()
    if (decoration) {
      return readable(token(decoration.ink), fill())
    }
    return props.tab.isPreview ? readable(tint(foreground(), fill(), 78), fill()) : foreground()
  }
  const sleeping = () =>
    props.tab.kind === 'agent-session'
      ? app.asleepChats().has(props.tab.entityId)
      : props.tab.terminal?.panes.some((p) => p.status === 'sleeping')
  effect(() => {
    if (props.active) {
      node()?.reveal({ horizontal: 'nearest', animated: false })
    }
  })
  function select() {
    const target = props.tab
    app.dock.focus(props.group, target.id)
    if (target.kind === 'editor') {
      app.documents.find(target.entityId)?.focus()
    }
  }
  return (
    <View
      class="flex-row items-center"
      ref={(v) => node.set(v)}
      style={{
        height: 26,
        borderRadius: 8,
        maxWidth: 200,
        paddingLeft: 9,
        paddingRight: 4,
        gap: 2,
        backgroundColor: fill()
      }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      focusWithinStyle={{ boxShadow: `inset 0 0 0 1px ${token('ring')}` }}
      onContextMenu={(e) =>
        app.run(Menu.popup(groupMenu(app, props.group, props.tab), e.pagePosition))
      }
    >
      <View
        class="flex-row items-center min-w-0"
        style={{ height: 26, gap: 5, flexShrink: 1 }}
        testID={`tab-${app.dock.layout()?.groups.findIndex((g) => g.id === props.group)}-${
          props.index
        }`}
        accessibilityLabel={title()}
        onPress={(event) => {
          select()
          if (event.clickCount === 2 && props.tab.isPreview) {
            app.command('promotePreviewTab', { tabId: props.tab.id })
          }
        }}
      >
        <If
          when={agent()}
          else={
            <If
              when={path()}
              else={
                <Icon
                  name={
                    props.tab.kind === 'terminal'
                      ? 'SquareTerminal'
                      : props.tab.kind === 'agent-session'
                        ? 'MessageSquare'
                        : props.tab.kind === 'git-graph'
                          ? 'GitFork'
                          : props.tab.kind === 'diff'
                            ? 'FileDiff'
                            : 'File'
                  }
                  size={14}
                  color={foreground()}
                />
              }
            >
              {(file) => <FileIcon path={file()} size={14} />}
            </If>
          }
        >
          {(id) => <AgentMark agent={id()} size={15} color={foreground()} />}
        </If>
        <Label size={12} color={ink()} italic={props.tab.isPreview}>
          {title()}
        </Label>
        <If when={mark()?.badge}>
          {(badge) => (
            <Label size={10} weight={600} color={ink()}>
              {badge()}
            </Label>
          )}
        </If>
        <If when={sleeping()}>
          <View testID="sleeping-agent" accessibilityLabel={tr('Sleeping')}>
            <Icon name="Moon" size={11} color={foreground()} />
          </View>
        </If>
        <If when={props.tab.isPinned}>
          <Icon name="Pin" size={11} color={foreground()} />
        </If>
      </View>
      <View class="items-center justify-center" style={{ width: 20, height: 20 }}>
        <If
          when={hover() || (props.active && !dirty())}
          else={
            <If when={dirty()}>
              <View
                testID="unsaved"
                style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: foreground() }}
              />
            </If>
          }
        >
          <Tool
            name="X"
            label={tr('Close tab {{title}}', { title: title() })}
            side={20}
            size={12}
            color={foreground()}
            onPress={() => requestCloseTab(app, props.tab.id)}
          />
        </If>
      </View>
    </View>
  )
}
