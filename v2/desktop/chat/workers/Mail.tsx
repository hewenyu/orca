/* oxlint-disable react/jsx-no-undef -- NSH supplies Each and If. */
import { tr } from '../../i18n/language'
import { View, computed, token, signal } from 'nsh'
import { Button } from 'nsh/base'
import {
  agentMessageHeading,
  agentMessageSenderCanOpen,
  agentMessageShownName,
  type AgentMessageHeading
} from '../../../../src/shared/agent-session/view/messages/agent-message-presentation'
import type {
  AgentMessageSender,
  AgentMessageSource
} from '../../../../src/shared/agent-session/journal/agent-session-message-source'
import type { NativeChatMessage } from '../../../../src/shared/native-chat/native-chat-types'
import { AgentMark } from '../../ui/AgentMark'
import { Label, Hint } from '../../ui/controls'
import type { Desktop } from '../../shell/desktop'
import { openParty } from './navigate'

const titles: Record<AgentMessageHeading, string> = {
  started: 'Started',
  'started-agent': 'Started',
  'reopened-worker': 'Reopened',
  'followed-up-worker': 'Follow-up',
  'handed-off': 'Handed off to',
  task: 'Task',
  coordinator: '',
  worker: '',
  generic: ''
}
function name(sender: AgentMessageSender) {
  return (
    sender.name?.trim() ||
    (sender.party.terminalHandle ? tr('Terminal') : agentMessageShownName(sender)) ||
    tr('Agent')
  )
}

export function Mail(props: {
  app: Desktop
  message: NativeChatMessage
  from: AgentMessageSource
}) {
  const all = signal(false)
  const heading = computed(() => agentMessageHeading(props.from, props.message))
  const visible = () => (all() ? props.from.senders : props.from.senders.slice(0, 3))
  const hidden = () => props.from.senders.length - visible().length
  const allowed = (item: AgentMessageSender) =>
    !item.host && !item.teammate && agentMessageSenderCanOpen(item)
  function visit(item: AgentMessageSender) {
    if (!allowed(item)) {
      return
    }
    const source = props.from.orchestration
    const ids =
      source?.message === 'mail-notice'
        ? source.messages
            .filter((row) => row.from === item.party.address)
            .slice(-50)
            .map((row) => row.messageId)
        : undefined
    props.app.run(openParty(props.app, item.party.address, item.agent, ids))
  }
  return (
    <View class="flex-row items-center" style={{ gap: 5, flexWrap: 'wrap' }}>
      <AgentMark
        agent={props.from.senders[0]?.agent}
        fallback={props.from.senders[0]?.party.terminalHandle ? 'SquareTerminal' : 'Sparkles'}
        size={13}
      />
      <If when={titles[heading()]}>
        <Label ink="muted-foreground">{tr(titles[heading()])}</Label>
      </If>
      <If when={!props.from.senders.length}>
        <Label weight={500}>{tr('Agent')}</Label>
      </If>
      <Each of={visible()}>
        {(sender, i) => (
          <Button
            testID={`mail-sender-${i()}`}
            accessibilityLabel={tr('Open {{name}}', { name: name(sender()) })}
            tooltip={
              <Hint
                text={
                  allowed(sender()) ? tr('Open {{name}}', { name: name(sender()) }) : name(sender())
                }
              />
            }
            disabled={!allowed(sender())}
            style={{
              minWidth: 0,
              maxWidth: '90%',
              paddingHorizontal: 2,
              paddingVertical: 1,
              borderRadius: 4
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
            onPress={() => visit(sender())}
          >
            <Label weight={500}>{name(sender())}</Label>
          </Button>
        )}
      </Each>
      <If when={props.from.senders.length > 3}>
        <Button onPress={() => all.set(!all())}>
          <Label size={12} ink="muted-foreground">
            {all() ? tr('Show less') : `+${hidden()}`}
          </Label>
        </Button>
      </If>
    </View>
  )
}
