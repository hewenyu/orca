import { tr } from '../i18n/language'
import { cleanup, computed, signal, View, Text } from 'nsh'
import {
  describeNativeChatRetryStatus,
  NATIVE_CHAT_RETRY_STATUS_COPY,
  remainingNativeChatRetrySeconds
} from '../../shared/native-chat/transcript/turns/native-chat-retry-status'
import { Icon } from '../ui/controls'
import { ChatAppearance } from './appearance'
import type { ChatProps } from './session'

function clock() {
  const first = Date.now()
  const tick = signal(first)
  const timer = setInterval(() => tick.set(Date.now()), 1000)
  cleanup(() => clearInterval(timer))
  return { first, tick }
}
export function TurnActivity(props: ChatProps) {
  const { chat } = props
  const face = ChatAppearance()
  const { first, tick } = clock()
  const retry = () => chat.state().activity?.retry
  const text = computed(() => {
    const turn = chat.state().latestTurn?.turn
    const activity = chat.state().activity
    const started =
      turn?.state === 'running' ? (turn.requestedAt ?? turn.startedAt ?? first) : first
    const seconds = Math.max(0, Math.floor((tick() - started) / 1000))
    const time = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
    const next = retry()
    if (next) {
      const { key, params } = describeNativeChatRetryStatus(
        next,
        remainingNativeChatRetrySeconds(next.retryAt, tick())
      )
      return tr(NATIVE_CHAT_RETRY_STATUS_COPY[key], params)
    }
    return `${activity?.text || tr('Working')} · ${time}`
  })
  return (
    <View
      class="flex-row items-center"
      testID="chat-activity"
      style={{ paddingHorizontal: 5, minHeight: 24, gap: 7 }}
    >
      <Icon
        name={retry() ? 'RefreshCw' : 'Sparkles'}
        size={13}
        ink={retry() ? 'notice' : 'muted-foreground'}
      />
      <Text
        style={{
          ...face().prose,
          flex: 1,
          numberOfLines: 1,
          color: face().muted,
          backgroundColor: face().background
        }}
      >
        {text()}
      </Text>
    </View>
  )
}
