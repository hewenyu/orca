/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { nativeChatToolRunOutcome } from '../../../src/shared/native-chat/tools/native-chat-tool-run-outcome'
import {
  continueNativeChatToolRunClause,
  nativeChatToolRunSentence,
  NATIVE_CHAT_TOOL_RUN_LIVE_SENTENCE_COPY,
  NATIVE_CHAT_TOOL_RUN_SENTENCE_COPY,
  NATIVE_CHAT_TOOL_RUN_SENTENCE_JOINERS as joiners
} from '../../../src/shared/native-chat/tools/native-chat-tool-run-sentence'
import { activityDetails, type Group } from './activity'
import { ChatAppearance } from './appearance'
import { activeLanguage, tr } from '../i18n/language'
import { View, signal, computed, token } from 'nsh'
import { Button } from 'nsh/base'
import { Icon, Label } from '../ui/controls'
import type { ChatProps } from './session'
import { ToolCard } from './ToolCard'
import { OpenedPullRequests } from './OpenedPullRequests'
import { Transcript, Message, Changes } from './Transcript'

function Activity(props: ChatProps & { group: Group }) {
  const { chat } = props
  const face = ChatAppearance()
  const open = signal(
    chat.app.prefs.device.flag('expandedTools') || chat.app.prefs.device.flag('expandedThinking')
  )
  const data = computed(() => activityDetails(props.group.messages, chat.turns.fileKey))
  const tail = () => props.group.messages.at(-1)
  const running = () =>
    props.group.messages.some((row) => row.state === 'running') ||
    data().blocks.some((block) => block.type === 'tool-call' && block.state === 'running')
  const outcome = computed(() =>
    nativeChatToolRunOutcome(data().blocks, { activeTurnIsWorking: chat.working() })
  )
  const summary = computed(() =>
    nativeChatToolRunSentence(
      data().blocks,
      { live: running() },
      {
        continuation: (text) => continueNativeChatToolRunClause(text, activeLanguage()),
        clause: (category, count, live) => {
          const words = (
            live ? NATIVE_CHAT_TOOL_RUN_LIVE_SENTENCE_COPY : NATIVE_CHAT_TOOL_RUN_SENTENCE_COPY
          )[category]
          return count === 1 ? tr(words.one) : tr(words.many, { value0: count })
        },
        pair: (first, second) => tr(joiners.pair, { value0: first, value1: second }),
        list: (leading, last) =>
          tr(joiners.list, { value0: leading.join(tr(joiners.separator)), value1: last })
      }
    )
  )
  return (
    <View style={{ paddingHorizontal: 18, paddingVertical: 4, gap: 4 }}>
      <Button
        testID="chat-work-run"
        class="flex-row items-center"
        onPress={() => open.set(!open())}
        style={{ minHeight: 28, gap: 6, paddingHorizontal: 5, borderRadius: 7 }}
        hoverStyle={{ backgroundColor: token('hover') }}
        focusVisibleStyle={{ boxShadow: `inset 0 0 0 2px ${token('ring')}` }}
      >
        <Icon name={summary() ? 'ListChecks' : 'Brain'} color={face().muted} size={15} />
        <Label color={face().muted} weight={500} lines={2}>
          {summary() ??
            (running()
              ? tr('Thinking…')
              : props.group.messages.some((row) => row.role === 'reasoning')
                ? tr('Thoughts')
                : tr('Tool result'))}
        </Label>
        <If when={outcome().failedCallCount}>
          <Icon name="CircleX" ink="destructive" size={14} />
        </If>
        <If when={outcome().interruptedCallCount}>
          <Label ink="notice" size={12}>
            {tr('Interrupted')}
          </Label>
        </If>
        <If when={!running() && outcome().succeeded && summary()}>
          <Icon name="Check" size={14} />
        </If>
        <Icon name={open() ? 'ChevronDown' : 'ChevronRight'} size={13} />
      </Button>
      <If when={open()}>
        <View
          style={{
            marginLeft: 12,
            borderLeftWidth: 1,
            borderColor: face().inlineBorder,
            paddingLeft: 10,
            gap: 4
          }}
        >
          <Each of={data().steps}>{(step) => <ActivityStep chat={chat} step={step()} />}</Each>
        </View>
      </If>
      <If when={tail()}>
        {(row) => (
          <>
            <Changes chat={chat} row={row()} />
            <OpenedPullRequests chat={chat} id={row().id} />
          </>
        )}
      </If>
    </View>
  )
}
function ActivityStep(
  props: ChatProps & { step: ReturnType<typeof activityDetails>['steps'][number] }
) {
  const thought = () => {
    const step = props.step
    return step.kind === 'thought' ? step.message : undefined
  }
  const tool = () => {
    const step = props.step
    return step.kind === 'tool' ? step : undefined
  }
  return (
    <View>
      <If when={thought()}>{(message) => <Message chat={props.chat} row={message()} child />}</If>
      <If when={tool()}>
        {(item) => <ToolCard chat={props.chat} pair={item().pair} files={item().files} />}
      </If>
    </View>
  )
}
export function TranscriptGroup(props: ChatProps & { group: Group }) {
  return (
    <If
      when={props.group.activity}
      else={<Transcript chat={props.chat} row={props.group.messages[0]} />}
    >
      <If when={props.group.lead}>
        {(message) => <Message chat={props.chat} row={message()} lead />}
      </If>
      <Activity chat={props.chat} group={props.group} />
    </If>
  )
}
