/* oxlint-disable react/jsx-no-undef -- NSH provides If and Each. */
import { tr } from '../i18n/language'
import { Scroll, View, computed, signal, effect, token, windowSize, keymap, cleanup } from 'nsh'
import { chatLaunch, disabled, defaultAgent } from '../settings/agents'
import { openChat, providers } from '../chat/open'
import { Menu } from 'nsh/desktop'
import { Input } from 'nsh/base'
import { Geist, Label, Row, Tool, Divider, Icon } from '../ui/controls'
import { Popup } from '../ui/dialog'
import { newEntry } from '../explorer/menu'
import { tabName } from '../panes/PaneCard'
import { quickOpen, type Choice } from './quick-open'
import { errorText } from '../shell/catalog'
import { installedAgents, agentNames, type Agent } from './agents'
import type { Desktop, ShellProps } from '../shell/desktop'

type SearchMode = 'quick' | 'omnibox'
const prompts: Record<SearchMode, string> = {
  quick: 'Go to file (or #symbol)...',
  omnibox: 'Search open tabs, files, agents…'
}
function matches(value: string, query: string) {
  return value.toLowerCase().includes(query.toLowerCase())
}
function localChoices(app: Desktop, mode: SearchMode, query: string): Choice[] {
  if (mode !== 'omnibox' || !query) {
    return []
  }
  const layout = app.dock.layout()
  return (
    layout?.tabs.flatMap((tab) => {
      const name = tabName(app, tab)
      const group = layout.groups.find((g) => g.tabIds.includes(tab.id))
      if (!group || !matches(name, query)) {
        return []
      }
      return [
        {
          title: name,
          description: tr('Open tab'),
          icon: tab.kind === 'terminal' ? 'SquareTerminal' : 'File',
          select: () => {
            app.dock.focus(group.id, tab.id)
            app.surface.set(null)
          }
        }
      ]
    }) ?? []
  )
}
export function Palette(
  props: ShellProps & {
    mode: SearchMode
    query?: string
    group?: string
    point?: { x: number; y: number }
  }
) {
  const { app, mode } = props
  const compact = mode === 'omnibox'
  const query = signal(props.query ?? '')
  const cursor = signal(0)
  const agents = signal<Agent[]>([])
  const files = signal<Choice[]>([])
  const busy = signal(false)
  const error = signal('')
  const group = props.group ?? app.dock.group()
  const terminal = (agent?: Agent) => {
    app.surface.set(null)
    app.run(app.dock.newTerminal(group, undefined, false, agent))
  }
  const launch = (agent: Agent) => {
    app.surface.set(null)
    app.run(openChat(app, agent, '', group))
  }
  if (compact) {
    app.run(installedAgents(app, app.catalog.project()?.id).then(agents.set))
  }
  const choices = computed<Choice[]>(() => {
    const local = localChoices(app, mode, query())
    if (compact) {
      const ordered = agents()
        .filter((id) => !disabled(app, id))
        .sort((a, b) => Number(b === defaultAgent(app)) - Number(a === defaultAgent(app)))
      for (const agent of ordered) {
        const showChat = chatLaunch(app, agent)
        if (
          (query() || showChat) &&
          matches(tr('{{agent}} chat', { agent: agentNames[agent] }), query())
        ) {
          local.push({
            title: agentNames[agent],
            icon: 'Sparkles',
            description: tr('Chat'),
            select: () => launch(agent)
          })
        }
        if (
          (query() || !showChat) &&
          matches(tr('{{agent}} terminal', { agent: agentNames[agent] }), query())
        ) {
          local.push({
            title: agentNames[agent],
            icon: 'SquareTerminal',
            description: tr('Terminal'),
            select: () => terminal(agent)
          })
        }
      }
    }
    return [...local, ...files()]
  })
  effect(() => {
    const text = query().trim()
    const id = app.catalog.activeId()
    files.set([])
    cursor.set(0)
    error.set('')
    if (!id || (!text && compact)) {
      busy.set(false)
      return
    }
    const controller = new AbortController()
    busy.set(true)
    const timeout = setTimeout(() => {
      void quickOpen(app, id, text, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) {
            files.set(value)
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            error.set(errorText(e))
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            busy.set(false)
          }
        })
    }, 120)
    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  })
  function move(delta: number) {
    const n = choices().length
    if (n) {
      cursor.update((i) => (i + delta + n) % n)
    }
  }
  cleanup(keymap.bind({ up: () => move(-1), down: () => move(1) }, { when: 'always' }))
  const width = compact ? 288 : Math.min(660, windowSize().width * 0.9)
  const x = compact
    ? props.point
      ? props.point.x - 13
      : (app.prefs.left() ? app.prefs.leftWidth() : 40) + 101
    : (windowSize().width - width) / 2
  const y = compact
    ? Math.max(8, Math.min(windowSize().height - 300, (props.point?.y ?? 5) + 32))
    : Math.floor(windowSize().height * 0.2)
  const start = computed(() => Math.max(0, cursor() - 8))
  return (
    <Popup width={width} x={x} y={y}>
      <View
        style={{
          paddingHorizontal: 11,
          borderBottomWidth: 1,
          borderColor: token('border'),
          flexDirection: 'row',
          alignItems: 'center'
        }}
      >
        <If when={!compact}>
          <View style={{ paddingRight: 9 }}>
            <Icon name="Search" size={16} />
          </View>
        </If>
        <Input
          autoFocus
          testID="query"
          value={query()}
          placeholder={tr(prompts[mode])}
          onChange={(e) => query.set(e.value)}
          onSubmit={() => choices()[cursor()]?.select()}
          style={{
            fontFamily: Geist,
            fontSize: compact ? 12 : 14,
            color: token('foreground'),
            height: compact ? 36 : 40,
            placeholderColor: token('muted-foreground'),
            flex: 1
          }}
        />
      </View>
      <If when={compact}>
        <View
          class="flex-row items-center gap-2"
          style={{
            height: 41,
            paddingHorizontal: 8,
            borderBottomWidth: 1,
            borderColor: token('border')
          }}
        >
          <Tool
            label={tr('New terminal')}
            name="SquareTerminal"
            testID="add-terminal"
            onPress={() => terminal()}
          />
          <Tool
            label={tr('New chat')}
            name="MessageSquare"
            testID="add-chat"
            onPress={() =>
              app.run(
                Menu.popup(
                  providers
                    .filter((id) => !disabled(app, id))
                    .map((agent) => ({
                      label: tr('{{agent}} Chat', { agent: agentNames[agent] }),
                      onSelect: () => launch(agent)
                    }))
                )
              )
            }
          />
          <Tool
            label={tr('New file')}
            name="FilePlus"
            testID="add-file"
            onPress={() => newEntry(app)}
          />
          <View class="flex-1" />
          <Tool
            label={tr('Settings')}
            name="Settings"
            size={12}
            onPress={() => {
              app.surface.set(null)
              app.show('settings')
            }}
          />
        </View>
      </If>
      <View
        style={{
          padding: 6,
          maxHeight: Math.min(440, windowSize().height - y - 100),
          flexShrink: 1
        }}
      >
        <If when={error()}>
          <Label ink="destructive" lines={3}>
            {error()}
          </Label>
        </If>
        <If when={!choices().length && !error() && !compact}>
          <View style={{ padding: 12 }}>
            <Label ink="muted-foreground">
              {busy()
                ? tr('Searching…')
                : query().startsWith('#') && query().trim().length < 3
                  ? tr('Type at least two characters to find a symbol')
                  : tr('No results')}
            </Label>
          </View>
        </If>
        <Scroll style={{ maxHeight: 348, flexShrink: 1 }}>
          <Each of={choices().slice(start())}>
            {(choice, index) => (
              <View class="flex-row items-center">
                <View class="flex-1 min-w-0">
                  <Row
                    style={{ height: compact ? 34 : 28 }}
                    icon={choice().icon}
                    label={choice().title}
                    testID={`result-${index() + start()}`}
                    shortcut={choice().description}
                    active={(!compact || !!query()) && index() + start() === cursor()}
                    onPress={() => choice().select()}
                  />
                </View>
                <If
                  when={
                    choice().description === 'Chat' || choice().description === 'Terminal'
                      ? agents().find((agent) => agentNames[agent] === choice().title)
                      : undefined
                  }
                >
                  {(agent) => (
                    <Tool
                      name="ChevronRight"
                      label={tr('Configure {{name}}', { name: choice().title })}
                      onPress={() =>
                        app.run(
                          Menu.popup([
                            { label: tr('Launch chat'), onSelect: () => launch(agent()) },
                            { label: tr('Launch terminal'), onSelect: () => terminal(agent()) },
                            {
                              label: tr('Agent settings…'),
                              onSelect: () => app.showSettings('agents')
                            }
                          ])
                        )
                      }
                    />
                  )}
                </If>
              </View>
            )}
          </Each>
        </Scroll>
        <If when={compact && !query()}>
          <Row
            style={{ height: 36 }}
            icon="Settings"
            label={tr('Agent settings…')}
            onPress={() => {
              app.surface.set(null)
              app.show('settings')
            }}
          />
        </If>
        <If when={!compact && choices().length >= 30}>
          <Divider />
          <Label size={11} ink="muted-foreground">
            {tr('Refine your search to narrow the results.')}
          </Label>
        </If>
      </View>
      <If when={!compact}>
        <View
          class="flex-row justify-end items-center"
          style={{
            gap: 8,
            paddingHorizontal: 14,
            height: 40,
            borderTopWidth: 1,
            borderColor: token('border')
          }}
        >
          <Each
            of={[
              ['Enter', 'Open'],
              ['Esc', 'Close'],
              ['↑↓', 'Move']
            ]}
          >
            {(hint) => (
              <View class="flex-row items-center gap-2">
                <View
                  class="bg-secondary"
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: token('border'),
                    paddingHorizontal: 8,
                    paddingVertical: 2
                  }}
                >
                  <Label size={10} weight={500}>
                    {hint()[0]}
                  </Label>
                </View>
                <Label size={11} ink="muted-foreground">
                  {tr(hint()[1])}
                </Label>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Popup>
  )
}
