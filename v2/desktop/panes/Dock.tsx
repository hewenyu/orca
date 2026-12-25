/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { tr } from '../i18n/language'
import { Scroll, View, computed, signal, token, type ViewRef } from 'nsh'
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import type { TabGroupLayoutNode } from '../../../src/shared/workspace-layout/tab-groups/tab-types'
import type { TerminalPaneLayoutNode } from '../../../src/shared/workspace-layout/terminal-tab-types'
import { PaneCard } from './PaneCard'
import { Palette } from '../workspaces/Palette'
import { Tool } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import type { Tab } from './layout'
import { collapsedTitleWidth } from '../shell/Rail'
import { groupMenu } from './group-menu'
import { TabPill, tabColors } from './TabPill'
import { editorAppearance } from '../editor/appearance'
import { chatAppearance } from '../chat/appearance'
import { terminalAppearance } from '../console/appearance'
import { openCommands } from '../console/commands'
import { FilePreview } from './FilePreview'

type Node = TabGroupLayoutNode | TerminalPaneLayoutNode

function edge(node: TabGroupLayoutNode | null | undefined, right: boolean): string | undefined {
  if (!node || node.type === 'leaf') {
    return node?.groupId
  }
  return edge(right && node.direction === 'horizontal' ? node.second : node.first, right)
}
function DockGroup(props: ShellProps & { group: string }) {
  const app = props.app
  const dock = app.dock
  const focused = () => dock.group() === props.group
  const atLeft = () =>
    !titleRow(app) && !app.prefs.left() && edge(dock.layout()?.groupLayout, false) === props.group
  const atRight = () =>
    !titleRow(app) && !app.prefs.right() && edge(dock.layout()?.groupLayout, true) === props.group
  let trigger: ViewRef | undefined
  const tab = computed(() => dock.tab(props.group))
  const terminal = terminalAppearance(app)
  const chat = chatAppearance(app)
  const editor = editorAppearance(app)
  const colors = computed(() => {
    const kind = tab()?.kind
    if (kind === 'terminal') {
      return tabColors(terminal().background, terminal().foreground)
    }
    if (kind === 'agent-session') {
      return tabColors(chat().background, chat().prose.color)
    }
    if (kind === 'editor' || kind === 'diff' || kind === 'conflict-review') {
      return tabColors(editor().background, editor().foreground)
    }
    return tabColors(token('tab-active-base'), token('foreground'))
  })
  function terminalRoot(active: Tab): TerminalPaneLayoutNode | null | undefined {
    const leafId = dock.focused(active)
    if (
      active.id === dock.expanded() &&
      leafId &&
      active.terminal?.panes.some((p) => p.leafId === leafId)
    ) {
      return { type: 'leaf', leafId }
    }
    return active.terminal?.root
  }
  const tabs = computed(() => {
    const layout = dock.layout()
    const group = layout?.groups.find((g) => g.id === props.group)
    return group?.tabIds.flatMap((id) => layout?.tabs.find((t) => t.id === id) ?? []) ?? []
  })
  const open = () => {
    dock.focus(props.group, tab()?.id)
    const target = props.group
    const workspace = app.workspace()
    app.run(
      Promise.resolve(trigger?.measure()).then((rect) => {
        if (!app.surface() && app.workspace() === workspace && dock.group() === target) {
          app.open({ kind: 'omnibox', group: target, point: rect?.pagePosition })
        }
      })
    )
  }
  return (
    <View
      testID="dock-group"
      class="flex-1 min-w-0 min-h-0 bg-background"
      style={{
        overflow: 'hidden',
        backgroundColor: colors().background,
        borderBottomLeftRadius: 0,
        borderBottomRightRadius: 0
      }}
    >
      <View
        testID={
          focused()
            ? `active-tab-${dock.layout()?.groups.findIndex((g) => g.id === props.group)}-${tabs().findIndex((t) => t.id === tab()?.id)}`
            : undefined
        }
        class="flex-row items-center"
        style={{
          height: 36,
          paddingLeft: atLeft() ? collapsedTitleWidth() - (app.prefs.rail() ? 40 : 0) + 6 : 6,
          paddingRight: atRight() ? 46 : 6,
          backgroundColor: colors().background,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Scroll horizontal class="flex-1" scrollbar={false}>
          <View class="flex-row items-center" style={{ height: 35, gap: 4 }}>
            <Each of={tabs()} key={(item) => item.id}>
              {(item, index) => (
                <TabPill
                  app={app}
                  tab={item()}
                  group={props.group}
                  index={index()}
                  active={tab()?.id === item().id}
                  focused={focused()}
                  colors={colors()}
                />
              )}
            </Each>
            <View
              ref={(node) => {
                trigger = node
              }}
              style={{ opacity: focused() ? 1 : 0.66 }}
            >
              <Tool
                name="Plus"
                color={colors().ink}
                label={tr('New tab')}
                testID="new-tab"
                onPress={open}
              />
            </View>
          </View>
        </Scroll>
        <View class="flex-row items-center" style={{ opacity: focused() ? 1 : 0.66 }}>
          <Tool
            name="Zap"
            label={tr('Quick Commands')}
            size={14}
            color={colors().ink}
            onPress={() => {
              dock.focus(props.group, tab()?.id)
              openCommands(app, props.group)
            }}
          />
          <If when={!tab()}>
            <Tool
              name="X"
              testID="close-empty-group"
              label={tr('Close group')}
              size={14}
              color={colors().ink}
              onPress={() => app.command('closeEmptyGroup', { groupId: props.group })}
            />
          </If>
          <Tool
            name="Ellipsis"
            color={colors().ink}
            label={tr('Pane Actions')}
            testID="pane-actions"
            size={15}
            onPress={() => app.run(Menu.popup(groupMenu(app, props.group, tab())))}
          />
        </View>
      </View>
      <If when={tab()} else={<EmptyGroup app={app} group={props.group} />}>
        {(current) => (
          <If
            when={terminalRoot(current())}
            else={<FilePreview app={app} tab={current()} group={props.group} />}
          >
            {(root) => (
              <Branch app={app} node={root()} path="" group={props.group} tab={current()} />
            )}
          </If>
        )}
      </If>
    </View>
  )
}

type BranchProps = ShellProps & { node: Node; path: string; group?: string; tab?: Tab }
function anchor(node: Node): string {
  if (node.type === 'split') {
    return anchor(node.first)
  }
  return 'groupId' in node ? node.groupId : node.leafId
}
function Split(props: BranchProps & { node: Extract<Node, { type: 'split' }> }) {
  const extent = signal(0)
  const axis = () =>
    props.tab
      ? props.node.direction === 'vertical'
        ? 'horizontal'
        : 'vertical'
      : props.node.direction
  const thickness = () => (props.tab ? props.app.prefs.device.size('dividerWidth') : 1)
  const path = (side: string) => (props.path ? `${props.path}.${side}` : side)
  function resized(sizes: number[]) {
    const total = sizes[0] + sizes[1]
    if (!total || !sizes[0] || !sizes[1]) {
      return
    }
    const ratios = [
      {
        path: props.path,
        ratio: sizes[0] / total,
        split: {
          direction: props.node.direction,
          first: anchor(props.node.first),
          second: anchor(props.node.second)
        }
      }
    ]
    if (props.tab) {
      props.app.command('setPaneRatios', { tabId: props.tab.id, ratios })
    } else {
      props.app.command('setGroupRatios', { ratios })
    }
  }
  return (
    <View
      class="flex-1 min-h-0 min-w-0 bg-chrome"
      onLayout={(e) =>
        extent.set(axis() === 'horizontal' ? e.bounds.size.width : e.bounds.size.height)
      }
    >
      <ResizablePanelGroup
        class="flex-1"
        axis={axis()}
        handleStyle={axis() === 'horizontal' ? { width: thickness() } : { height: thickness() }}
        handleClass={
          props.tab ? 'bg-seam group-hover:bg-ring' : 'bg-split-divider group-hover:bg-ring'
        }
        handleAccessibilityLabel={tr(props.tab ? 'Resize terminal pane' : 'Resize tab group')}
        renderHandle={() => (
          <View
            testID={props.tab ? 'pane-divider' : 'group-divider'}
            style={{ width: 1, height: 1 }}
          />
        )}
        onResize={(e) => resized(e.sizes)}
      >
        <ResizablePanel minSize={85} size={extent() ? (props.node.ratio ?? 0.5) * extent() : null}>
          <Branch
            app={props.app}
            node={props.node.first}
            path={path('first')}
            group={props.group}
            tab={props.tab}
          />
        </ResizablePanel>
        <ResizablePanel minSize={85}>
          <Branch
            app={props.app}
            node={props.node.second}
            path={path('second')}
            group={props.group}
            tab={props.tab}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
    </View>
  )
}
function Branch(props: BranchProps) {
  const split = computed(() => (props.node.type === 'split' ? props.node : undefined))
  const groupId = computed(() => ('groupId' in props.node ? props.node.groupId : undefined))
  const leaf = computed(() => {
    const node = props.node
    return 'leafId' in node
      ? props.tab?.terminal?.panes.find((p) => p.leafId === node.leafId)
      : undefined
  })
  return (
    <View class="flex-1 min-h-0 min-w-0">
      <If when={split()}>
        {(node) => (
          <Split
            app={props.app}
            node={node()}
            path={props.path}
            group={props.group}
            tab={props.tab}
          />
        )}
      </If>
      <If when={groupId()}>{(id) => <DockGroup app={props.app} group={id()} />}</If>
      <If when={leaf()}>
        {(pane) => (
          <If when={props.tab}>
            {(tab) => (
              <PaneCard app={props.app} pane={pane()} tab={tab()} group={props.group ?? ''} />
            )}
          </If>
        )}
      </If>
    </View>
  )
}
function EmptyGroup(props: ShellProps & { group: string }) {
  return (
    <View
      class="flex-1 min-h-0 items-center justify-center bg-background"
      style={{ padding: 12 }}
      onPressDown={() => {
        if (props.group && props.group !== props.app.dock.group()) {
          props.app.dock.focus(props.group)
        }
      }}
    >
      <Palette app={props.app} inline mode="omnibox" group={props.group} />
    </View>
  )
}
function titleRow(app: ShellProps['app']) {
  const layout = app.dock.layout()?.groupLayout
  return (!app.prefs.left() || !app.prefs.right()) && (!layout || layout.type === 'split')
}

export function Dock(props: ShellProps) {
  const app = props.app
  return (
    <View
      class="flex-1 min-w-0 min-h-0 bg-background"
      style={{
        marginTop: titleRow(app) ? 36 : 0,
        borderBottomWidth: 1,
        borderLeftWidth: app.prefs.left() ? 1 : 0,
        borderRightWidth: app.prefs.right() ? 0 : 1,
        borderColor: token('border'),
        borderBottomLeftRadius: 10,
        borderBottomRightRadius: app.prefs.right() ? 0 : 10,
        borderTopLeftRadius: app.prefs.left() || titleRow(app) ? 10 : 0,
        borderTopRightRadius: app.prefs.right() ? 0 : 10,
        overflow: 'hidden'
      }}
    >
      <If when={app.dock.layout()?.groupLayout} else={<EmptyGroup app={app} group="" />}>
        {(root) => <Branch app={app} node={root()} path="" />}
      </If>
    </View>
  )
}
