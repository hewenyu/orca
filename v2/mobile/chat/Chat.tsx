/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { cleanup, effect, signal, untracked, View } from 'nsh'
import { Input } from 'nsh/base'
import { tr } from '../../desktop/i18n/language'
import { resource, type Context } from '../workspace/resource'
import {
  Action,
  Body,
  colors,
  Empty,
  Group,
  Label,
  Row,
  Tool,
  Warning,
  notice
} from '../ui/controls'
import { agents, chats, conversation, create, type Conversation, type Agent } from './session'
import { Transcript } from './Transcript'
import { Prompts } from './Prompts'

export function Chats(p: { ctx: Context }) {
  const { ctx } = p
  const { phone, session, place } = ctx
  const data = resource((cancel) => chats(ctx, cancel))
  const starting = signal<Agent>()
  const error = signal('')
  const route = phone.stack.routes().at(-1)
  let active = true
  cleanup(() => {
    active = false
  })
  let visited = false
  effect(() => {
    const top = phone.stack.routes().at(-1) === route
    if (top && visited) {
      untracked(() => void data.refresh())
    }
    visited = true
  })
  const open = (tab: Conversation) => phone.push({ session, place, name: 'chat', tab })
  async function start(agent: Agent) {
    if (starting()) {
      return
    }
    starting.set(agent)
    error.set('')
    try {
      const tab = await create(ctx, agent)
      if (active && phone.stack.routes().at(-1) === route) {
        open(tab)
      }
    } catch (problem) {
      error.set(notice(problem))
    } finally {
      starting.set(undefined)
    }
  }
  return (
    <Body>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Label size={14} ink="sub" grow>
          {place.title}
        </Label>
        <Tool
          id="refresh-chats"
          label="Refresh"
          glyph="RefreshCw"
          disabled={data.pending()}
          onPress={() => void data.refresh()}
        />
      </View>
      <Warning message={error() || data.error()} />
      <If when={data.result()}>
        {(result) => (
          <>
            <If when={result().list.length}>
              <Group title="Chats">
                <Each of={result().list} key={(tab) => tab.sessionId}>
                  {(tab, i) => (
                    <Row
                      id={`chat-${i()}`}
                      glyph="MessageSquare"
                      title={tab().title}
                      subtitle={agents[tab().agent]}
                      onPress={() => open(tab())}
                    />
                  )}
                </Each>
              </Group>
            </If>
            <If
              when={result().available.length}
              else={
                <Empty
                  glyph="Bot"
                  title="No agents available"
                  message="Check the agent settings on your computer."
                />
              }
            >
              <Group title="New chat">
                <Each of={result().available}>
                  {(agent) => (
                    <Row
                      id={`new-${agent()}`}
                      glyph="Plus"
                      title={agents[agent()]}
                      detail={starting() === agent() ? tr('Opening…') : undefined}
                      disabled={!!starting()}
                      onPress={() => void start(agent())}
                    />
                  )}
                </Each>
              </Group>
            </If>
          </>
        )}
      </If>
    </Body>
  )
}

export function ChatScreen(p: { ctx: Context; tab: Conversation }) {
  const chat = conversation(p.ctx, p.tab)
  const { stream, receipt } = chat
  const state = stream.state
  const queued = () => state().queuedMessages?.length ?? 0
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <If
        when={chat.confirm()}
        else={
          <>
            <View
              style={{
                flexDirection: 'row',
                paddingHorizontal: 14,
                alignItems: 'center',
                gap: 8,
                height: 38
              }}
            >
              <Label grow size={13} ink="sub" lines={1}>
                {p.ctx.place.title}
              </Label>
              <If when={queued()}>
                <Label size={13}>
                  {tr('Queued')} {queued()}
                </Label>
              </If>
              <Label
                id={chat.ready() ? 'chat-live' : 'chat-pending'}
                ink={chat.ready() ? 'good' : 'sub'}
                size={13}
              >
                {tr(chat.working() ? 'Working…' : chat.ready() ? 'Connected' : 'Connecting…')}
              </Label>
            </View>
            <Transcript chat={chat} />
            <Prompts chat={chat} />
            <If when={chat.error() || state().error}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 14
                }}
              >
                <View style={{ flex: 1 }}>
                  <Warning message={chat.error() || state().error || ''} />
                </View>
                <Tool id="dismiss" label="Dismiss" glyph="X" onPress={() => chat.error.set('')} />
              </View>
            </If>
            <If when={receipt.uncertain()}>
              <Group>
                <Row title={tr('Retry original')} onPress={receipt.retry} />
                <Row title={tr('Discard copy')} onPress={receipt.discard} />
              </Group>
            </If>
            <View
              style={{
                padding: 12,
                flexDirection: 'row',
                gap: 8,
                alignItems: 'center',
                borderTopWidth: 1,
                borderColor: colors().divider
              }}
            >
              <Input
                testID="compose"
                multiline
                placeholder={tr('Message')}
                autoCapitalize="sentences"
                value={chat.text()}
                onChange={(event) => chat.change(event.value)}
                style={{
                  flex: 1,
                  height: 62,
                  padding: 12,
                  fontSize: 16,
                  lineHeight: 21,
                  borderRadius: 17,
                  color: colors().ink,
                  backgroundColor: colors().raised
                }}
              />
              <If when={chat.working()}>
                <Tool
                  id="stop"
                  glyph="Square"
                  label="Stop"
                  disabled={!chat.ready() || stream.stopping()}
                  onPress={() => chat.run(stream.stop())}
                />
              </If>
              <Tool
                id="send"
                glyph="ArrowUp"
                label="Send"
                primary
                disabled={!chat.canSend()}
                onPress={() => chat.run(chat.send())}
              />
            </View>
          </>
        }
      >
        {(item) => (
          <Body>
            <Label weight={600} size={18}>
              {item().title}
            </Label>
            <Label>{item().description}</Label>
            <Action
              title={item().action}
              onPress={() => {
                const action = item().run
                chat.confirm.set(undefined)
                chat.run(action())
              }}
            />
            <Action title="Cancel" onPress={() => chat.confirm.set(undefined)} />
          </Body>
        )}
      </If>
    </View>
  )
}
