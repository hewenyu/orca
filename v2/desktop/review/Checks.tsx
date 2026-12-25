/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import {
  reviewRefreshIntervalMs,
  normalizePRAutoRefreshCadence
} from '../../../src/shared/source-control/hosted-review/review-refresh-policy'
import { View, effect, signal, untracked, computed, cleanup, batch } from 'nsh'
import { Label, Tool } from '../ui/controls'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { Blocker } from './Blocker'
import { Runs } from './Runs'
import { readReview, target, type Target, type Source } from './service'
type Props = ShellProps & { target: Target }
function Branch(props: Props) {
  const { app, target: t } = props
  const error = signal('')
  const state = signal<Source>()
  const version = signal(0)
  let pending: AbortController | undefined
  let closed = false
  let manual = false
  async function load(force: boolean) {
    if (closed) {
      return
    }
    pending?.abort()
    const controller = new AbortController()
    pending = controller
    error.set('')
    if (force) {
      state.set(undefined)
    }
    try {
      const source = await readReview(app, t, force, controller.signal)
      if (!controller.signal.aborted) {
        manual = force
        batch(() => {
          state.set(source)
          version.update((v) => v + 1)
        })
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        error.set(errorText(reason))
        state.set(undefined)
      }
    } finally {
      if (pending === controller) {
        pending = undefined
      }
    }
  }
  const refresh = () => void load(true)
  if (t.branch && t.operation === 'unknown') {
    untracked(() => void load(false))
  }
  effect(() => {
    const review = state()?.review
    const cadence = normalizePRAutoRefreshCadence(app.settings.value('prAutoRefresh'))
    if (!review) {
      return
    }
    const ms = reviewRefreshIntervalMs(
      { state: review.state, checksStatus: review.status, selected: true },
      cadence
    )
    if (!ms) {
      return
    }
    const timer = setInterval(() => {
      if (!pending && !app.surface()) {
        void load(false)
      }
    }, ms)
    return () => clearInterval(timer)
  })
  cleanup(() => {
    closed = true
    pending?.abort()
  })
  const data = computed(() => {
    const source = state()
    return source ? [{ id: version(), source }] : []
  })
  const operation =
    t.operation === 'rebase' ? 'Rebase' : t.operation === 'merge' ? 'Merge' : t.operation
  return (
    <View class="flex-1 min-h-0" testID="checks-panel">
      <If when={!state()}>
        <View style={{ padding: 16, gap: 5 }}>
          <If
            when={t.operation !== 'unknown'}
            else={
              <Label size={12} ink={error() ? 'destructive' : 'muted-foreground'} lines={8}>
                {error() ||
                  tr(
                    !t.branch
                      ? 'Check out a branch to view checks.'
                      : 'Checking for a pull request…'
                  )}
              </Label>
            }
          >
            <Label size={14} weight={600}>
              {tr('{{action}} in progress', { action: tr(operation) })}
            </Label>
            <Label ink="muted-foreground" lines={3}>
              {tr('PR checks will be available after the operation completes')}
            </Label>
          </If>
          <If when={error()}>
            <Tool name="RefreshCw" label={tr('Retry')} testID="retry-review" onPress={refresh} />
          </If>
        </View>
      </If>
      <Each of={data()} key={(d) => d.id}>
        {(d) => (
          <View class="flex-1 min-h-0">
            <If when={d().source.review}>
              {(r) => <Runs app={app} target={t} review={r()} refresh={refresh} manual={manual} />}
            </If>
            <If when={d().source.eligibility}>
              {(e) => (
                <View>
                  <Blocker app={app} eligibility={e()} target={t} refresh={refresh} />
                  <View style={{ marginLeft: 10 }}>
                    <Tool
                      name="RefreshCw"
                      label={tr('Refresh')}
                      testID="refresh-review"
                      onPress={refresh}
                    />
                  </View>
                </View>
              )}
            </If>
          </View>
        )}
      </Each>
    </View>
  )
}

export function Checks(props: ShellProps) {
  const { app } = props
  const branch = computed(() => {
    const tree = app.catalog.active()
    const current = app.source.state()
    return tree && current && !app.source.error() ? [target(tree, current)] : []
  })
  return (
    <View class="flex-1 min-h-0">
      <If when={!branch().length}>
        <View style={{ padding: 12 }}>
          <Label size={12} lines={5} ink="muted-foreground">
            {app.source.error() || tr('Reading branch…')}
          </Label>
          <Tool name="RefreshCw" label={tr('Refresh')} onPress={app.source.refresh} />
        </View>
      </If>
      <Each of={branch()} key={(item) => JSON.stringify(item)}>
        {(t) => <Branch app={app} target={t()} />}
      </Each>
    </View>
  )
}
