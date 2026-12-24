/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { agentJournalCardReturnedItemIds } from '../../../src/shared/agent-session/requests/agent-session-queued-submission'
import { TurnActivity } from './TurnActivity'
import { View, List, computed, token } from 'nsh'
import { TextView } from 'nsh/base'
import type { AgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import { Geist, Label, Icon, Action, Tool } from '../ui/controls'
import { createChat, type SessionProps, type ChatProps } from './session'
import { Queue } from './Queue'
import { Composer } from './Composer'

function Welcome(props: ChatProps) {
  const { chat } = props
  return (
    <View
      testID="chat-start"
      class="flex-1 justify-center items-center"
      style={{ gap: 11, paddingHorizontal: 15 }}
    >
      <View
        class="items-center justify-center bg-muted"
        style={{ width: 48, height: 48, borderRadius: 24 }}
      >
        <Icon name="MessageSquare" size={23} ink="foreground" />
      </View>
      <Label weight={500}>{`Start a chat with ${chat.name}`}</Label>
      <Label
        ink="muted-foreground"
        lines={2}
      >{`Ask ${chat.name} to inspect code, explain output, or make a change.`}</Label>
    </View>
  )
}
function Transcript(props: { row: AgentJournalRenderItem }) {
  const body = () => props.row.body
  const text = computed(() => {
    const b = body()
    if (b.kind === 'message') {
      return b.blocks
        .map((block) =>
          block.type === 'text' ? block.text : block.type === 'image-ref' ? block.path : ''
        )
        .join('\n')
    }
    if (b.kind === 'status') {
      return b.text
    }
    if (b.kind === 'tool-call') {
      return b.name
    }
    if (b.kind === 'diff') {
      return b.path
    }
    return ''
  })
  const user = () => {
    const b = body()
    return b.kind === 'message' && b.role === 'user'
  }
  return (
    <View
      style={{
        paddingHorizontal: 19,
        paddingVertical: 7,
        alignItems: user() ? 'flex-end' : 'stretch'
      }}
    >
      <View
        testID={user() ? 'chat-user' : `chat-${body().kind}`}
        style={{
          backgroundColor: user() ? token('muted') : 'transparent',
          padding: user() ? 12 : 0,
          borderWidth: user() ? 1 : 0,
          borderColor: token('border'),
          borderRadius: 14,
          maxWidth: user() ? '88%' : '100%'
        }}
      >
        <TextView
          markdown={text()}
          selectable
          options={{ math: true }}
          styles={{
            root: { fontSize: 13, fontFamily: Geist, color: token('foreground'), lineHeight: 20 },
            code: { fontSize: 12 }
          }}
        />
      </View>
    </View>
  )
}

function Notice(props: ChatProps) {
  const { chat } = props
  const { app, menu } = chat
  const missing = () => chat.setup() === 'cliMissing' || chat.setup() === 'agentCommandNotRunnable'
  return (
    <If when={chat.needsAccess()}>
      <View
        class="flex-row items-center"
        testID="chat-access"
        style={{
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 8,
          paddingHorizontal: 9,
          paddingVertical: 5,
          gap: 7
        }}
      >
        <Icon name="Info" ink="notice" />
        <Label size={12} grow lines={3}>
          {missing()
            ? `Install ${chat.name} locally and refresh to start chatting.`
            : `${chat.name} isn't signed in.`}
        </Label>
        <If when={!missing()}>
          <Action testID="chat-login" label="Sign in" onPress={() => app.run(chat.signIn())} />
        </If>
        <Tool
          name="RefreshCw"
          label="Check access"
          disabled={menu.loading()}
          onPress={() => app.run(chat.recheck())}
        />
        <Tool name="X" label="Dismiss" onPress={() => chat.dismissed.set(true)} />
      </View>
    </If>
  )
}
export function NativeChat(props: SessionProps) {
  const chat = createChat(props)
  const { app, state, stream } = chat
  const rows = computed(() => {
    const returned = agentJournalCardReturnedItemIds(state().submissions)
    return state().items.filter((item) => item.body.kind !== 'turn' && !returned.has(item.itemId))
  })
  const tree = app.catalog.active()
  return (
    <View testID={`chat-${chat.agent}`} class="flex-1 min-h-0 bg-background">
      <View
        class="flex-row items-center justify-end"
        style={{ height: 26, paddingHorizontal: 5, gap: 2 }}
      >
        <If when={state().hasOlder}>
          <Action
            label={stream.loading() ? 'Loading…' : 'Load older messages'}
            disabled={stream.loading()}
            onPress={() => app.run(stream.older())}
          />
        </If>
        <View class="flex-1" />
        <Tool
          name="MessageSquare"
          size={13}
          label="New chat"
          onPress={() => app.open({ kind: 'omnibox', group: chat.group })}
        />
        <Tool
          name="Columns2"
          size={13}
          label="Split right"
          onPress={() => app.run(app.dock.newTerminal(chat.group, 'right'))}
        />
        <Tool
          name="Settings"
          size={13}
          label="Chat settings"
          onPress={() => app.show('settings')}
        />
      </View>
      <If when={rows().length > 0} else={<Welcome chat={chat} />}>
        <List
          each={rows()}
          style={{ flex: 1, minHeight: 0 }}
          initialScrollAtEnd
          maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 60 }}
          onLoadMoreAtStart={() => app.run(stream.older())}
          keyExtractor={(item) => item.itemId}
        >
          {(item) => <Transcript row={item()} />}
        </List>
      </If>
      <View style={{ paddingHorizontal: 18, paddingBottom: 9, gap: 6 }}>
        <If when={state().error}>
          <Label size={12} lines={3} ink="destructive">
            {state().error}
          </Label>
        </If>
        <If when={chat.working()}>
          <TurnActivity chat={chat} />
        </If>

        <If when={chat.receipt.uncertain()}>
          <View class="flex-row items-center" testID="chat-unconfirmed" style={{ gap: 6 }}>
            <Icon name="Info" ink="notice" />
            <Label size={12} grow lines={3}>
              Delivery is unconfirmed. Check the timeline and queue before retrying.
            </Label>
            <Action label="Retry original" disabled={!chat.ready()} onPress={chat.receipt.retry} />
            <Action label="Discard copy" onPress={chat.receipt.discard} />
          </View>
        </If>
        <Queue chat={chat} />
        <Composer chat={chat}>
          <Notice chat={chat} />
        </Composer>
        <View class="flex-row items-center" style={{ height: 19, paddingHorizontal: 10, gap: 6 }}>
          <Icon size={12} name="Server" />
          <Label ink="muted-foreground" size={11}>
            Local
          </Label>
          <Icon size={12} name="Folder" />
          <Label ink="muted-foreground" size={11}>
            {tree?.path.split('/').pop()}
          </Label>
          <If when={tree?.branch}>
            <Icon size={12} name="GitBranch" />
            <Label ink="muted-foreground" size={11}>
              {tree?.branch.replace(/^refs\/heads\//, '')}
            </Label>
          </If>
        </View>
      </View>
    </View>
  )
}
