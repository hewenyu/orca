/* oxlint-disable react/jsx-no-undef -- If and Each are NSH compiler primitives. */
import { Scroll, View, computed, signal, token, type ViewRef } from 'nsh'
import { ResizablePanel, ResizablePanelGroup } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { TabGroupLayoutNode } from '../../../src/shared/workspace-layout/tab-groups/tab-types'
import type { TerminalPaneLayoutNode } from '../../../src/shared/workspace-layout/terminal-tab-types'
import { PaneCard, tabName } from './PaneCard'
import { Action, Icon, Label, Tool } from '../ui/controls'
import type { Desktop, ShellProps } from '../shell/desktop'
import type { Tab } from './layout'
import { requestCloseTab } from './close'
import { openCommands } from '../console/commands'
import { FilePreview } from './FilePreview'

type Node = TabGroupLayoutNode | TerminalPaneLayoutNode

function groupMenu(app: Desktop, group: string, tab?: Tab): MenuItem[] {
  const dock = app.dock
  const actions: MenuItem[] = [
    { label: 'New terminal', onSelect: () => app.run(dock.newTerminal(group)) },
    { label: 'Split group right', onSelect: () => app.run(dock.newTerminal(group, 'right')) },
    { label: 'Split group down', onSelect: () => app.run(dock.newTerminal(group, 'down')) },
    { type: 'separator' },
    { label: 'Quick Commands…', onSelect: () => openCommands(app, group) },
    { label: 'Quick Open…', onSelect: () => app.open({ kind: 'quick' }) }
  ]
  if (tab) {
    actions.push(
      { type: 'separator' },
      {
        label: 'Rename tab…',
        onSelect: () =>
          app.open({
            kind: 'title',
            title: 'Rename tab',
            initial: tabName(app, tab),
            save: (text) =>
              dock.command('renameTab', { tabId: tab.id, kind: 'custom', title: text || null })
          })
      },
      {
        label: 'Move tab to the right',
        disabled: (dock.layout()?.groups.find((g) => g.id === group)?.tabIds.length ?? 0) < 2,
        onSelect: () =>
          app.command('splitGroup', { tabId: tab.id, besideGroupId: group, direction: 'right' })
      },
      { label: 'Close tab', onSelect: () => requestCloseTab(app, tab.id) }
    )
  }
  return actions
}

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
  const atLeft = () => !app.prefs.left() && edge(dock.layout()?.groupLayout, false) === props.group
  const atRight = () => !app.prefs.right() && edge(dock.layout()?.groupLayout, true) === props.group
  let trigger: ViewRef | undefined
  const tab = computed(() => dock.tab(props.group))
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
      class="flex-1 min-w-0 min-h-0 bg-terminal"
      style={{
        overflow: 'hidden',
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
        class="flex-row items-center bg-terminal"
        style={{
          height: 36,
          paddingLeft: atLeft() ? (app.prefs.rail() ? 131 : 171) : 6,
          paddingRight: atRight() ? 46 : 6,
          backgroundColor: token(atLeft() ? 'chrome' : 'terminal'),
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Scroll horizontal class="flex-1" scrollbar={false}>
          <View class="flex-row items-center" style={{ height: 35, gap: 4 }}>
            <Each of={tabs()} key={(item) => item.id}>
              {(item, index) => (
                <View
                  class="flex-row items-center"
                  style={{
                    height: 26,
                    opacity: focused() ? 1 : 0.85,
                    borderRadius: 8,
                    maxWidth: 200,
                    paddingLeft: 9,
                    paddingRight: 5,
                    gap: 2,
                    backgroundColor:
                      tab()?.id === item().id
                        ? token(focused() ? 'tab-selected' : 'tab-soft')
                        : 'transparent'
                  }}
                  hoverStyle={{ backgroundColor: token('hover') }}
                  onContextMenu={(e) =>
                    app.run(Menu.popup(groupMenu(app, props.group, item()), e.pagePosition))
                  }
                >
                  <View
                    class="flex-row items-center"
                    style={{ height: 26, gap: 5, flexShrink: 1 }}
                    testID={`tab-${dock.layout()?.groups.findIndex((g) => g.id === props.group)}-${index()}`}
                    onPress={() => dock.focus(props.group, item().id)}
                  >
                    <Icon
                      name={
                        item().kind === 'terminal'
                          ? 'SquareTerminal'
                          : item().kind === 'agent-session'
                            ? 'MessageSquare'
                            : item().kind === 'git-graph'
                              ? 'GitFork'
                              : item().kind === 'diff'
                                ? 'FileDiff'
                                : item().kind === 'conflict-review'
                                  ? 'GitMerge'
                                  : 'File'
                      }
                      size={13}
                      ink="foreground"
                    />
                    <Label size={12}>{tabName(app, item())}</Label>
                  </View>
                  <If
                    when={
                      app.documents.dirty().has(item().entityId) ||
                      (item().kind === 'agent-session' && app.drafts.dirty(item().entityId))
                    }
                  >
                    <View
                      testID="unsaved"
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 4,
                        backgroundColor: token('foreground'),
                        marginHorizontal: 3
                      }}
                    />
                  </If>
                  <Tool
                    name="X"
                    label={`Close tab ${tabName(app, item())}`}
                    side={20}
                    size={11}
                    onPress={() => requestCloseTab(app, item().id)}
                  />
                </View>
              )}
            </Each>
            <View
              ref={(node) => {
                trigger = node
              }}
              style={{ opacity: focused() ? 1 : 0.66 }}
            >
              <Tool name="Plus" label="New tab" testID="new-tab" onPress={open} />
            </View>
          </View>
        </Scroll>
        <Tool
          name="Ellipsis"
          label="Pane Actions"
          testID="pane-actions"
          size={15}
          onPress={() => app.run(Menu.popup(groupMenu(app, props.group, tab())))}
        />
      </View>
      <If when={tab()} else={<EmptyGroup app={app} group={props.group} />}>
        {(current) => (
          <If
            when={current().terminal?.root}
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
        handleClass={
          props.tab ? 'bg-seam group-hover:bg-ring' : 'bg-split-divider group-hover:bg-ring'
        }
        handleAccessibilityLabel={props.tab ? 'Resize terminal pane' : 'Resize tab group'}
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
    <View class="flex-1 min-h-0 bg-terminal items-center justify-center gap-3">
      <Action
        label="New terminal"
        onPress={() => props.app.run(props.app.dock.newTerminal(props.group))}
      />
      <Action label="Quick Open…" onPress={() => props.app.open({ kind: 'quick' })} />
    </View>
  )
}
export function Dock(props: ShellProps) {
  const app = props.app
  return (
    <View
      class="flex-1 min-w-0 min-h-0 bg-terminal"
      style={{
        borderBottomWidth: 1,
        borderColor: token('border'),
        borderBottomLeftRadius: 8,
        borderBottomRightRadius: app.prefs.right() ? 0 : 8,
        borderTopLeftRadius: app.prefs.left() ? 8 : 0,
        borderTopRightRadius: app.prefs.right() ? 0 : 8,
        overflow: 'hidden'
      }}
    >
      <If when={app.dock.layout()?.groupLayout} else={<EmptyGroup app={app} group="" />}>
        {(root) => <Branch app={app} node={root()} path="" />}
      </If>
    </View>
  )
}
