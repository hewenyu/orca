/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { ChatAppearance } from './appearance'
import { reduceEffects } from '../settings/device'
import { tr } from '../i18n/language'
import { Clipboard, View, signal, computed, token } from 'nsh'
import { Button } from 'nsh/base'
import { Icon, Label, Tool } from '../ui/controls'
import type {
  NativeChatMessage,
  NativeChatSubagentEntry
} from '../../../src/shared/native-chat/native-chat-types'
import type { ChatProps } from './session'
import { parts, prose } from './blocks'
import { visit } from './links'
import { ChatLinks } from '../inspector/LinkPreview'
import { Formatted } from './Formatted'
import { ChatImage } from './ChatImage'
import { ToolCard } from './ToolCard'
import { Mail } from './workers/Mail'
import { TaskList } from './TaskList'
import { OpenedPullRequests } from './OpenedPullRequests'
import { TurnChanges } from './TurnChanges'
import { ChatNotice } from './ChatNotice'

type RowProps = ChatProps & { row: NativeChatMessage; child?: boolean; lead?: boolean }
export function AgentLine(props: ChatProps & { agent: NativeChatSubagentEntry }) {
  const item = () => props.chat.turns.agents().get(props.agent.id) ?? props.agent
  return (
    <Button
      class="flex-row items-center"
      style={{ minHeight: 29, borderRadius: 7, paddingHorizontal: 6, gap: 7 }}
      hoverStyle={{ backgroundColor: token('hover') }}
      onPress={() => props.chat.turns.drawer.set(item().id)}
    >
      <Icon name="Users" size={14} />
      <Label grow>{item().label}</Label>
      <If when={item().operation}>
        <Label size={12} ink="muted-foreground">
          {item().operation?.toolName}
        </Label>
      </If>
      <Label size={11} ink={item().state === 'failed' ? 'destructive' : 'muted-foreground'}>
        {item().state}
      </Label>
      <Icon name="ChevronRight" size={13} />
    </Button>
  )
}
export function Changes(props: RowProps) {
  const diff = () =>
    props.child || !props.chat.app.prefs.device.flag('chatTurnDiff')
      ? undefined
      : props.chat.turns.changes().get(props.row.id)
  return (
    <If when={diff()}>
      {(entry) => (
        <TurnChanges
          open={(path) => props.chat.app.run(visit(props.chat, path, true))}
          run={props.chat.app.run}
          diff={entry()}
        />
      )}
    </If>
  )
}
export function Message(props: RowProps) {
  const { chat } = props
  const face = ChatAppearance()
  const { app } = chat
  const user = () => props.row.role === 'user' && !props.row.from
  const thoughts = () => props.row.role === 'reasoning'
  const running = () => props.row.state === 'running'
  const notice = () => props.row.role === 'system'
  const expanded = signal(app.prefs.device.flag('expandedThinking'))
  const detail = signal(false)
  const hover = signal(false)
  const selected = signal('')
  const lines = computed(() => parts(props.row))
  const text = computed(() => prose(props.row))
  const value = () => selected() || text()
  const info = computed(() => {
    const item = chat.rows.index().get(props.row.id)?.body
    return item?.kind === 'status' ? item : undefined
  })
  const warning = () =>
    !!info()?.failure ||
    info()?.tone === 'error' ||
    info()?.tone === 'warning' ||
    props.row.unsent === true
  const frame = () => info()?.providerFrame
  const sender = () => props.row.from
  const card = () => !!sender()
  const long = () => card() && (text().length > 70 || text().includes('\n'))
  const summary = () => long() && !expanded()
  const mail = () => props.row.from?.orchestration?.message === 'mail-notice'
  const label = () =>
    user() ? 'chat-user' : notice() ? 'chat-status' : mail() ? 'chat-mail' : 'chat-message'
  const tinted = () => face().warning
  const canCopy = () => !!text().trim() && !notice() && !thoughts()
  const canBranch = () => !props.child && chat.rows.mayFork(props.row)
  const canRewind = () => !props.child && chat.rows.mayRewind(props.row)
  const actions = () => canCopy() || canBranch() || canRewind()
  return (
    <View
      testID={label()}
      style={{
        paddingHorizontal: props.child ? 10 : 20,
        paddingVertical: notice() ? 4 : 7,
        alignItems: user() ? 'flex-end' : 'stretch',
        gap: 3
      }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
    >
      <If when={sender()}>{(source) => <Mail app={app} from={source()} message={props.row} />}</If>
      <View
        style={{
          paddingHorizontal: card() ? 9 : user() || warning() ? 12 : 0,
          paddingVertical: user() || warning() || card() ? 8 : 0,
          marginLeft: card() ? 19 : 0,
          maxWidth: user() ? '88%' : '100%',
          backgroundColor: user() || card() ? face().user : warning() ? tinted() : 'transparent',
          borderWidth: user() || warning() ? 1 : 0,
          borderColor: warning() ? '#d9770648' : face().userBorder,
          borderRadius: user() ? 14 : 10,
          gap: 6
        }}
      >
        <If when={card() ? props.row.timestamp : null}>
          {(stamp) => (
            <Label size={11} ink="muted-foreground">
              {new Date(stamp()).toLocaleString()}
            </Label>
          )}
        </If>
        <If when={summary()}>
          <Label lines={3}>{text()}</Label>
        </If>
        <If when={thoughts()}>
          <Button
            testID="chat-thinking"
            class="flex-row items-center"
            style={{ minHeight: 24, gap: 6 }}
            onPress={() => expanded.set(!expanded())}
          >
            <Icon name="Brain" size={13} />
            <Label ink="muted-foreground">{running() ? tr('Thinking…') : tr('Thoughts')}</Label>
            <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={12} />
          </Button>
        </If>
        <If when={!summary() && (!thoughts() || expanded())}>
          <Each of={lines()}>
            {(line) => (
              <View style={{ minWidth: 0, gap: 4 }}>
                <If when={line().text}>
                  <If
                    when={notice()}
                    else={
                      <Formatted
                        text={line().text ?? ''}
                        run={app.run}
                        streaming={running()}
                        onSelection={(value) => selected.set(value)}
                        onLink={(url) => app.run(visit(chat, url))}
                      />
                    }
                  >
                    <ChatNotice
                      chat={chat}
                      row={props.row}
                      text={line().text ?? ''}
                      warning={warning()}
                    />
                  </If>
                </If>
                <If
                  when={
                    !running() && !notice() && line().text && app.prefs.device.flag('linkPreviews')
                  }
                >
                  <ChatLinks app={app} text={line().text ?? ''} />
                </If>
                <If when={line().image}>
                  {(image) => <ChatImage chat={chat} path={image().path} alt={image().alt} />}
                </If>
                <If when={line().tasks}>{(plan) => <TaskList list={plan()} />}</If>
                <If when={line().tool}>
                  {(tool) => <ToolCard chat={chat} pair={tool()} files={line().edits} />}
                </If>
                <Each of={line().agents ?? []}>
                  {(agent) => <AgentLine chat={chat} agent={agent()} />}
                </Each>
                <If when={line().background}>
                  {(task) => <Label lines={2}>{`${task().label} · ${task().state}`}</Label>}
                </If>
              </View>
            )}
          </Each>
        </If>
        <If when={long()}>
          <Button
            testID="mail-more"
            style={{
              alignSelf: 'flex-start',
              paddingVertical: 3,
              paddingHorizontal: 2,
              borderRadius: 5
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
            onPress={() => {
              selected.set('')
              expanded.set(!expanded())
            }}
          >
            <Label size={12} weight={500}>
              {expanded() ? tr('Show less') : tr('Show more')}
            </Label>
          </Button>
        </If>
        <If when={frame()}>
          <Button
            class="flex-row items-center"
            style={{ gap: 4, minHeight: 23 }}
            onPress={() => detail.set(!detail())}
          >
            <Icon name={detail() ? 'ChevronDown' : 'ChevronRight'} size={12} />
            <Label size={12} ink="muted-foreground">
              {tr('Provider details')}
            </Label>
          </Button>
          <If when={detail()}>
            <Label size={12} lines={14} ink="muted-foreground">
              {frame()?.payload.head}
            </Label>
          </If>
        </If>
        <If when={props.row.deliveryState || props.row.unsent}>
          <Label size={11} ink="notice">
            {props.row.unsent
              ? tr('Not sent')
              : props.row.deliveryState === 'pending'
                ? tr('Sending…')
                : tr('Delivery unconfirmed')}
          </Label>
        </If>
      </View>
      <If when={actions()}>
        <View
          class="flex-row items-center"
          style={{
            minHeight: 22,
            gap: 2,
            justifyContent: user() ? 'flex-end' : 'flex-start',
            opacity: hover() || !!selected() || !user() ? 1 : 0,
            transitionProperty: 'opacity',
            transitionDuration: reduceEffects() ? 0 : 120
          }}
          focusWithinStyle={{ opacity: 1 }}
        >
          <If when={user() ? props.row.timestamp : null}>
            {(time) => (
              <Label color={face().muted} size={11}>
                {new Date(time()).toLocaleTimeString()}
              </Label>
            )}
          </If>
          <If when={canCopy()}>
            <Tool
              name="Copy"
              testID="chat-copy"
              label={tr('Copy message')}
              size={12}
              side={22}
              onPress={() => app.run(Clipboard.writeText(value()))}
            />
            <Tool
              name="Quote"
              testID="chat-quote"
              label={tr('Quote reply')}
              size={12}
              side={22}
              onPress={() => chat.history.quote(value())}
            />
          </If>
          <If when={canBranch()}>
            <Tool
              name="GitFork"
              testID="chat-fork"
              label={tr('Fork conversation')}
              size={12}
              side={22}
              disabled={chat.sending()}
              onPress={() => app.run(chat.history.fork(props.row))}
            />
          </If>
          <If when={canRewind()}>
            <Tool
              name="History"
              testID="chat-rewind"
              label={tr('Rewind to this message')}
              size={12}
              side={22}
              disabled={chat.working() || chat.sending()}
              onPress={() => app.run(chat.history.rewind(props.row))}
            />
          </If>
          <If when={selected()}>
            <Label size={11} ink="muted-foreground">
              {tr('Selection')}
            </Label>
          </If>
        </View>
      </If>
      <If when={!props.lead}>
        <Changes chat={chat} row={props.row} child={props.child} />
      </If>
      <If when={!props.child && !props.lead}>
        <OpenedPullRequests chat={chat} id={props.row.id} />
      </If>
    </View>
  )
}
export function Transcript(props: RowProps) {
  return (
    <Each of={[props.row]} key={(row) => row.id}>
      {(message) => <Message chat={props.chat} row={message()} child={props.child} />}
    </Each>
  )
}
