/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, computed, signal, token } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { chatPaneKey } from '../../../src/shared/agent-session/view/chat-pane-address'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import { age, tr } from '../i18n/language'
import { AgentMark } from '../ui/AgentMark'
import { Icon, Label, Tool } from '../ui/controls'
import { uiScale } from '../settings/device'
import { label, type Workspace } from '../shell/catalog'
import type { Desktop, ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { agentNames } from './agents'
import { treeMenu } from './project-menus'

import { sleeping } from './sleep'

type Session = {
  paneKey: string
  tabId: string
  worktreeId: string
  agent: string
  title: string
  state: 'blocked' | 'waiting' | 'working' | 'done'
}

function agents(app: Desktop, worktreeId: string) {
  const entries: Session[] = []
  const seen = new Set<string>()
  for (const tab of app.dock.layoutFor(worktreeId)?.tabs ?? []) {
    function add(paneKey: string, launch?: string, pending?: string) {
      if (seen.has(paneKey)) {
        return
      }
      const row = app.liveAgents().get(paneKey)
      if (row?.worktreeId && row.worktreeId !== worktreeId) {
        return
      }
      const agent = row?.agentType || launch
      if (!agent || agent === 'unknown') {
        return
      }
      const state = row?.state ?? (pending !== undefined ? 'working' : 'done')
      if (state === 'done' && (!row || row.paneSleep || row.receivedAt <= app.readAt())) {
        return
      }
      const title =
        tab.customTitle ||
        tab.generatedTitle ||
        row?.prompt ||
        pending ||
        (isSupportedPersonalTuiAgent(agent) ? agentNames[agent] : agent)
      entries.push({ paneKey, tabId: tab.id, agent, state, worktreeId, title })
      seen.add(paneKey)
    }
    if (tab.kind === 'agent-session') {
      add(chatPaneKey(tab.entityId), tab.agentSessionAgent)
    }
    for (const pane of tab.terminal?.panes ?? []) {
      if (pane.status === 'sleeping' || pane.status === 'exited') {
        continue
      }
      add(`${tab.id}:${pane.leafId}`, pane.launchStatus?.agent, pane.launchStatus?.prompt)
    }
  }
  const order = { blocked: 0, waiting: 1, working: 2, done: 3 }
  return entries.sort((a, b) => order[a.state] - order[b.state])
}

function stateInk(state: Session['state']) {
  return state === 'blocked'
    ? 'destructive'
    : state === 'waiting'
      ? 'notice'
      : state === 'working'
        ? 'positive'
        : 'muted-foreground'
}

function Mark(props: { row: Session; stacked?: boolean }) {
  return (
    <View
      class="items-center justify-center"
      style={{
        width: 22,
        height: 22,
        borderRadius: 11,
        marginLeft: props.stacked ? -5 : 0,
        backgroundColor: token('chrome'),
        borderWidth: 1,
        borderColor: token('worktree-sidebar-border')
      }}
    >
      <AgentMark agent={props.row.agent} size={14} />
      <View
        style={{
          position: 'absolute',
          bottom: 0,
          right: 0,
          width: 7,
          height: 7,
          borderRadius: 4,
          backgroundColor: token(stateInk(props.row.state)),
          borderWidth: 1,
          borderColor: token('chrome')
        }}
      />
    </View>
  )
}

function reference(tree: Workspace) {
  if (tree.linkedGitLabMR) {
    return `!${tree.linkedGitLabMR}`
  }
  const number =
    tree.linkedPR || tree.linkedBitbucketPR || tree.linkedAzureDevOpsPR || tree.linkedGiteaPR
  return number ? `#${number}` : ''
}

export function WorkspaceRow(props: ShellProps & { tree: Workspace; guides: boolean[] }) {
  const { app } = props
  const depth = () => props.guides.length
  const hover = signal(false)
  const expanded = signal(false)
  const rowWidth = signal(200)
  const space = () => rowWidth() / Math.max(1, uiScale())
  const markLimit = () => (space() < 210 ? 1 : space() < 255 ? 2 : 3)
  const compactActions = () => !!sessions().length && space() < 190
  const tree = () => props.tree
  const active = () => app.catalog.activeId() === tree().id
  const asleep = computed(() => sleeping(app, tree().id))
  const sessions = computed(() => agents(app, tree().id))
  const project = computed(() => app.catalog.projects().find((p) => p.id === tree().repoId))
  const ports = computed(
    () => app.ports.groups().find((group) => group.id === tree().id)?.ports.length ?? 0
  )
  const compact = () => app.settings.checked('compactWorktreeCards')
  const branch = () =>
    project()?.kind === 'git' ? tree().branch.replace(/^refs\/heads\//, '') : ''
  const detail = () => !!reference(tree()) || (!compact() && branch() && branch() !== label(tree()))
  const actions = (point?: { x: number; y: number }) =>
    app.run(
      Menu.popup(
        [
          { label: tr('Ports'), onSelect: openPorts },
          { type: 'separator' },
          ...treeMenu(app, tree())
        ],
        point
      )
    )
  const fill = () =>
    active() ? token('worktree-sidebar-accent') : hover() ? token('hover') : 'transparent'
  function openPorts() {
    app.select(tree().id)
    switchPanel(app, 'ports')
  }
  return (
    <View style={{ paddingLeft: depth() * 12, marginVertical: 1 }}>
      <Each of={props.guides}>
        {(more, i) => (
          <If when={more()}>
            <View
              style={{
                position: 'absolute',
                left: i() * 12 + 5,
                top: -3,
                bottom: -3,
                width: 1,
                backgroundColor: token('ring')
              }}
            />
          </If>
        )}
      </Each>
      <If when={depth()}>
        <View
          style={{
            position: 'absolute',
            left: depth() * 12 - 7,
            top: -3,
            height: compact() ? 17 : 22,
            width: 8,
            borderLeftWidth: 1,
            borderBottomWidth: 1,
            borderBottomLeftRadius: 5,
            borderColor: token('ring')
          }}
        />
      </If>
      <View
        class="flex-row items-center min-w-0"
        style={{
          minHeight: compact() ? 30 : 38,
          paddingHorizontal: 7,
          gap: 3,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: active() ? token('worktree-sidebar-border') : 'transparent',
          backgroundColor: fill(),
          boxShadow: active() ? `inset 0 0 0 1px ${token('selected')}` : 'none',
          opacity: asleep() && !tree().isUnread && !hover() ? 0.74 : 1
        }}
        onLayout={(event) => rowWidth.set(event.bounds.size.width)}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        onContextMenu={(e) => actions(e.pagePosition)}
      >
        <Button
          class="flex-1 flex-row min-w-0 items-center"
          accessibilityLabel={label(tree())}
          testID={`workspace-${label(tree())}`}
          style={{ minHeight: compact() ? 28 : 36, paddingVertical: 4, gap: 5 }}
          onPress={() => app.select(tree().id)}
          onContextMenu={(e) => actions(e.pagePosition)}
        >
          <If when={tree().isUnread}>
            <View
              style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: token('focus') }}
            />
          </If>
          <View class="flex-1 min-w-0" style={{ gap: 1 }}>
            <View class="flex-row items-center" style={{ gap: 4 }}>
              <Label weight={tree().isUnread ? 600 : active() ? 500 : 400}>{label(tree())}</Label>
              <If when={tree().isMainWorktree && project()?.kind === 'git'}>
                <Icon name="House" size={12} />
              </If>
              <If when={tree().isPinned}>
                <View testID={`pin-${label(tree())}`}>
                  <Icon name="Pin" size={11} />
                </View>
              </If>
              <If when={asleep()}>
                <View accessibilityLabel={tr('Sleeping')}>
                  <Icon name="Moon" size={12} />
                </View>
              </If>
            </View>
            <If when={detail()}>
              <View class="flex-row items-center" style={{ gap: 4 }}>
                <If when={branch() && branch() !== label(tree())}>
                  <Icon name="GitBranch" size={11} />
                  <Label size={11} ink="muted-foreground">
                    {branch()}
                  </Label>
                </If>
                <If when={reference(tree())}>
                  <Icon name="GitPullRequest" size={11} ink="focus" />
                  <Label ink="focus" size={11} weight={500}>
                    {reference(tree())}
                  </Label>
                </If>
              </View>
            </If>
          </View>
        </Button>
        <If when={sessions().length}>
          <Button
            class="flex-row items-center"
            testID={`agents-${label(tree())}`}
            accessibilityLabel={tr('Agents')}
            style={{ minHeight: 26, paddingHorizontal: 1 }}
            onPress={() =>
              sessions().length === 1 ? app.openTarget(sessions()[0]) : expanded.set(!expanded())
            }
          >
            <Each of={sessions().slice(0, markLimit())} key={(row) => row.paneKey}>
              {(row, index) => <Mark row={row()} stacked={index() > 0} />}
            </Each>
            <If when={sessions().length > markLimit()}>
              <Label size={10}>{`+${sessions().length - markLimit()}`}</Label>
            </If>
            <If when={sessions().length > 1 && space() >= 175}>
              <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={11} />
            </If>
          </Button>
        </If>
        <If when={hover()}>
          <If when={!compactActions()}>
            <Tool name="Plug" label={tr('Ports')} size={14} side={21} onPress={openPorts} />
          </If>
          <Tool
            name="Ellipsis"
            label={tr('Workspace actions')}
            size={15}
            side={21}
            onPress={() => actions()}
          />
        </If>
        <If when={!hover() && !compactActions() && ports()}>
          <Button class="flex-row items-center" style={{ gap: 2 }} onPress={openPorts}>
            <Icon name="Plug" size={12} />
            <Label size={11} ink="muted-foreground">
              {ports()}
            </Label>
          </Button>
        </If>
        <If when={!hover() && !sessions().length && !ports()}>
          <Label size={10} ink="muted-foreground">
            {age(
              app.catalog.visited()[tree().id] ??
                (tree().lastActivityAt || project()?.addedAt || 0),
              app.clock()
            )}
          </Label>
        </If>
      </View>
      <If when={expanded() && sessions().length > 1}>
        <View
          style={{
            marginLeft: 13,
            paddingLeft: 6,
            borderLeftWidth: 1,
            borderColor: token('border')
          }}
        >
          <Each of={sessions()} key={(row) => row.paneKey}>
            {(row) => (
              <Button
                class="flex-row items-center"
                style={{ minHeight: 30, borderRadius: 7, gap: 5, paddingHorizontal: 4 }}
                hoverStyle={{ backgroundColor: token('hover') }}
                onPress={() => app.openTarget(row())}
              >
                <Mark row={row()} />
                <Label grow size={12}>
                  {row().title}
                </Label>
                <Label size={11} ink={stateInk(row().state)}>
                  {tr(row().state)}
                </Label>
              </Button>
            )}
          </Each>
        </View>
      </If>
    </View>
  )
}
