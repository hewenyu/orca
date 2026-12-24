import { cleanup, computed, signal, View } from 'nsh'
import { Icon, Label } from '../ui/controls'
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
      const attempt = next.attempt
        ? ` ${next.attempt}${next.maxAttempts ? `/${next.maxAttempts}` : ''}`
        : ''
      const delay = next.retryAt ? Math.ceil((next.retryAt - tick()) / 1000) : 0
      return `${next.kind.replaceAll('_', ' ')}${next.httpStatus ? ` (${next.httpStatus})` : ''} · Retry${attempt}${delay > 0 ? ` in ${delay}s` : '…'}`
    }
    return `${activity?.text || 'Working'} · ${time}`
  })
  return (
    <View
      class="flex-row items-center"
      testID="chat-activity"
      style={{ paddingHorizontal: 5, height: 24, gap: 7 }}
    >
      <Icon
        name={retry() ? 'RefreshCw' : 'Sparkles'}
        size={13}
        ink={retry() ? 'notice' : 'muted-foreground'}
      />
      <Label grow ink={retry() ? 'notice' : 'muted-foreground'} size={12}>
        {text()}
      </Label>
    </View>
  )
}
