/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { View, signal, effect, token, type ViewRef } from 'nsh'
import { Button } from 'nsh/base'
import { tr } from '../i18n/language'
import { Label, Icon } from '../ui/controls'
import { selection } from '../ui/surfaces'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { AgentMark } from '../ui/AgentMark'
import { FileIcon } from '../ui/FileIcon'
import { tabName } from '../panes/PaneCard'
import type { Choice } from './quick-open'
import type { Desktop } from '../shell/desktop'

export type SearchMode = 'quick' | 'omnibox'
export const prompts: Record<SearchMode, string> = {
  quick: 'Go to file (or #symbol)...',
  omnibox: 'Search open tabs, files, agents…'
}
export function matches(value: string, query: string) {
  return value.toLowerCase().includes(query.toLowerCase())
}
export function localChoices(app: Desktop, mode: SearchMode, query: string): Choice[] {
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
export function Result(props: {
  choice: Choice
  testID: string
  active: boolean
  compact: boolean
}) {
  const ref = signal<ViewRef>()
  effect(() => {
    if (props.active) {
      ref()?.reveal({ vertical: 'nearest', animated: false })
    }
  })
  return (
    <View class="flex-1 min-w-0" ref={(node) => ref.set(node)}>
      <Button
        class="flex-row items-center"
        style={{
          ...selection(props.active),
          height: props.compact ? 35 : 30,
          gap: 8,
          borderRadius: 7,
          paddingHorizontal: 8
        }}
        testID={props.testID}
        accessibilityLabel={props.choice.title}
        hoverStyle={{ backgroundColor: token('hover') }}
        onPress={() => props.choice.select()}
      >
        <If
          when={props.choice.agent}
          else={
            <If when={props.choice.path} else={<Icon name={props.choice.icon} size={15} />}>
              {(path) => <FileIcon path={path()} />}
            </If>
          }
        >
          {(agent) => <AgentMark agent={agent()} size={16} />}
        </If>
        <Label size={13} weight={500}>
          {props.choice.title}
        </Label>
        <If when={props.choice.description} else={<View class="flex-1" />}>
          {(description) => (
            <Label grow size={11} ink="muted-foreground">
              {description()}
            </Label>
          )}
        </If>
        <If when={props.choice.binding}>{(binding) => <ShortcutKeyCombo binding={binding()} />}</If>
      </Button>
    </View>
  )
}
