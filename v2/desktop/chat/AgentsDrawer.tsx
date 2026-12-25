/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { List, View, Scroll, token, keymap, effect } from 'nsh'
import { Label, Tool } from '../ui/controls'
import { ChatAppearance } from './appearance'
import { Transcript, AgentLine } from './Transcript'
import type { ChatProps } from './session'

export function AgentsDrawer(props: ChatProps) {
  const { chat } = props
  const face = ChatAppearance()
  const { turns } = chat
  const { drawer, selected, messages } = turns
  function close() {
    drawer.set(undefined)
    if (chat.app.dock.group() === chat.group && !chat.app.surface()) {
      chat.history.focus.update((n) => n + 1)
    }
  }
  effect(() => {
    if (drawer() !== undefined && !chat.app.surface() && chat.app.dock.group() === chat.group) {
      return keymap.bind({ escape: close }, { when: 'always' })
    }
  })
  return (
    <If when={drawer() !== undefined}>
      <View
        class="absolute inset-0"
        style={{ zIndex: 15, backgroundColor: '#0000002c', alignItems: 'flex-end' }}
      >
        <View class="absolute inset-0" onPress={close} />
        <View
          class="bg-background"
          style={{
            width: '100%',
            maxWidth: 468,
            backgroundColor: face().background,
            height: '100%',
            borderLeftWidth: 1,
            borderColor: token('border')
          }}
        >
          <View
            class="flex-row items-center"
            style={{
              gap: 6,
              paddingHorizontal: 8,
              minHeight: 39,
              borderBottomWidth: 1,
              borderColor: token('border')
            }}
          >
            <If when={drawer()}>
              <Tool name="ArrowLeft" label={tr('All agents')} onPress={() => drawer.set('')} />
            </If>
            <Label grow weight={600}>
              {selected()?.label || 'Agents'}
            </Label>
            <Label ink="muted-foreground" size={11}>
              {selected()?.state}
            </Label>
            <Tool name="X" testID="agents-close" label={tr('Close agents')} onPress={close} />
          </View>
          <If
            when={drawer()}
            else={
              <Scroll class="flex-1" style={{ padding: 9 }}>
                <Each of={[...turns.agents().values()]} key={(row) => row.id}>
                  {(agent) => <AgentLine chat={chat} agent={agent()} />}
                </Each>
              </Scroll>
            }
          >
            <If when={selected()}>
              {(agent) => (
                <View style={{ padding: 10, gap: 4 }}>
                  <Label size={12} ink="muted-foreground" lines={2}>
                    {[
                      agent().agentType,
                      agent().model,
                      agent().effort,
                      (agent().tokens ?? 0)
                        ? tr('{{count}} tokens', { count: agent().tokens ?? 0 })
                        : ''
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Label>
                  <If when={!messages().length}>
                    <Label size={13} lines={14}>
                      {agent().lastMessage ||
                        agent().operation?.toolName ||
                        tr('Waiting for activity…')}
                    </Label>
                  </If>
                </View>
              )}
            </If>
            <List
              each={messages()}
              initialScrollAtEnd
              class="flex-1"
              keyExtractor={(item) => item.id}
            >
              {(item) => <Transcript chat={chat} row={item()} child />}
            </List>
          </If>
        </View>
      </View>
    </If>
  )
}
