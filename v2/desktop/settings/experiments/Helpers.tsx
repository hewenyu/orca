/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { signal, cleanup } from 'nsh'
import { tr } from '../../i18n/language'
import { record } from '../../shell/records'
import { errorText } from '../../shell/catalog'
import type { ShellProps } from '../../shell/desktop'
import { Action } from '../../ui/controls'
import { Toggle, Line } from '../controls'
import type { BunAotRuntimeStatus } from '../../../../src/shared/runtime/bun-aot-runtime-contract'

type Status = Partial<BunAotRuntimeStatus> & { enabled?: boolean; busy?: boolean }
export function Helpers(props: ShellProps) {
  const status = signal<Status>({})
  let timer: ReturnType<typeof setTimeout> | undefined
  let latest = 0
  let closed = false
  async function refresh(action: 'status' | 'install' | 'cancel' | 'remove' = 'status') {
    const current = ++latest
    clearTimeout(timer)
    try {
      const reply = await props.app.client.call('experimental.bunAot', { action })
      if (closed || current !== latest) {
        return
      }
      if (!record(reply) || typeof reply.state !== 'string') {
        throw new Error(tr('Invalid response'))
      }
      status.set(reply)
      if (reply.busy === true) {
        timer = setTimeout(() => void refresh(), 350)
      }
    } catch (error) {
      if (!closed && current === latest) {
        status.set({ error: errorText(error) })
      }
    }
  }
  void refresh()
  cleanup(() => {
    closed = true
    clearTimeout(timer)
  })
  const message = () => {
    const s = status()
    if (s.killSwitched) {
      return tr('Bun AOT runtime is temporarily disabled.')
    }
    if (s.disabledAfterFailure) {
      return tr('Disabled after a startup failure.')
    }
    if (s.error) {
      return s.error
    }
    if (!s.supported && s.state) {
      return tr('Unsupported platform or architecture.')
    }
    if (s.state === 'verifying') {
      return tr('Verifying…')
    }
    if (s.busy) {
      return s.totalBytes
        ? tr('Downloading... {{percent}}%', {
            percent: Math.floor((100 * (s.downloadedBytes ?? 0)) / s.totalBytes)
          })
        : tr('Downloading…')
    }
    if (s.enabled && !s.activeInSession) {
      return tr('Restart to apply.')
    }
    if (s.activeInSession) {
      return tr('Enabled')
    }
    return ''
  }
  return (
    <>
      <Toggle
        id="settings-bun-aot"
        title="Bun AOT runtime"
        description={
          status().bundled
            ? 'Run background helpers on the bundled native Bun AOT runtime for faster startup and lower memory use. Restart to apply.'
            : 'Download Bun AOT to start background helpers faster and use less memory. Restart to apply. Turn off to switch back to Node.js.'
        }
        checked={status().enabled === true}
        disabled={
          !status().supported || status().busy || (status().killSwitched && !status().enabled)
        }
        onChange={(v) => void refresh(v ? 'install' : 'remove')}
      />
      <If when={message()}>
        <Line title="" label={message()}>
          <If when={status().busy}>
            <Action
              variant="ghost"
              label={tr('Cancel')}
              testID="settings-bun-cancel"
              onPress={() => void refresh('cancel')}
            />
          </If>
          <If when={!status().busy && !!status().error}>
            <Action
              label={tr('Retry')}
              onPress={() => void refresh(status().supported ? 'install' : 'status')}
            />
          </If>
        </Line>
      </If>
    </>
  )
}
