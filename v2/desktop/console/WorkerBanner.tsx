/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { View, computed, signal, effect, token } from 'nsh'
import { Button } from 'nsh/base'
import {
  pollWorkerAutoClose,
  readWorkerAutoCloseReply,
  formatWorkerAutoCloseCountdown,
  WORKER_AUTO_CLOSE_GRACE_MS,
  type WorkerAutoCloseState
} from '../../../src/shared/orchestration/workers/worker-auto-close'
import type { ShellProps } from '../shell/desktop'
import { Icon, Label } from '../ui/controls'

type Subject = { paneKey: string } | { sessionId: string }
export function WorkerBanner(props: ShellProps & { subject: Subject }) {
  const { app } = props
  const now = signal(app.clock())
  const state = signal<WorkerAutoCloseState | null>(null)
  const pending = signal(false)
  const active = computed(() => {
    const current = state()
    return current && !current.kept ? current : null
  })
  let generation = 0
  effect(() => {
    const subject = props.subject
    const controller = new AbortController()
    state.set(null)
    pending.set(false)
    generation++
    const read = () =>
      app.client
        .call('orchestration.workerAutoClose', subject, 10000, controller.signal)
        .then(readWorkerAutoCloseReply)
        .catch(() => null)
    const stop = pollWorkerAutoClose(read, (value) => {
      if (!pending()) {
        now.set(Date.now())
        state.set(value)
      }
    })
    return () => {
      stop()
      controller.abort()
      generation++
    }
  })
  effect(() => {
    if (!active()?.closesAt) {
      return
    }
    const timer = setInterval(() => now.set(Date.now()), 1000)
    return () => clearInterval(timer)
  })
  const label = computed(() => {
    const value = active()
    const owner = value?.boundTo
    const at = value?.closesAt
    const remaining = at ? formatWorkerAutoCloseCountdown(at, now()) : ''
    if (owner) {
      return tr(remaining ? 'Closes with {{name}} in {{time}}' : 'Closes with {{name}}', {
        name: owner.name || owner.agent || tr('worker'),
        time: remaining ?? ''
      })
    }
    return remaining
      ? tr('Finished · closes in {{time}}', { time: remaining })
      : tr('Closes {{count}} min after finishing', {
          count: Math.round(WORKER_AUTO_CLOSE_GRACE_MS / 60000)
        })
  })
  async function keep() {
    if (!active() || pending()) {
      return
    }
    const current = generation
    pending.set(true)
    try {
      const result = await app.client.call('orchestration.workerKeepOpen', {
        ...props.subject,
        keep: true
      })
      if (current === generation) {
        state.set(readWorkerAutoCloseReply(result))
      }
    } finally {
      if (current === generation) {
        pending.set(false)
      }
    }
  }
  return (
    <If when={active()}>
      <View
        testID="worker-auto-close"
        class="flex-row items-center bg-muted"
        style={{ paddingHorizontal: 8, gap: 6, minHeight: 29 }}
      >
        <Icon name="Clock" size={12} />
        <If when={!active()?.boundTo}>
          <Label size={11} weight={600} ink="muted-foreground">
            {tr('Worker')}
          </Label>
        </If>
        <Label grow size={12} ink="muted-foreground">
          {label()}
        </Label>
        <Button
          testID="keep-worker"
          style={{ paddingHorizontal: 6, paddingVertical: 4, borderRadius: 6 }}
          hoverStyle={{ backgroundColor: token('hover') }}
          disabled={pending()}
          onPress={() => app.run(keep())}
        >
          <Label size={12} weight={500}>
            {tr('Keep open')}
          </Label>
        </Button>
      </View>
    </If>
  )
}
