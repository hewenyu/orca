import { cleanup, mount, signal, Text, View } from 'nsh'
import { Button } from 'nsh/base'
import { maintainRuntime } from './connection'

function App() {
  const status = signal('Connecting…')
  const detail = signal('')
  const connection = maintainRuntime({
    connecting: (reconnect) => {
      status.set(reconnect ? 'Reconnecting…' : 'Connecting…')
      detail.set('')
    },
    connected: (runtime, pid) => {
      runtime.subscribe(
        'agentStatus.subscribe',
        {},
        (value) => {
          if (value && typeof value === 'object' && 'rows' in value && Array.isArray(value.rows)) {
            status.set('Connected')
            detail.set(`PID ${pid}   ·   Agent sessions ${value.rows.length}`)
          }
        },
        () => {
          status.set('Disconnected')
          detail.set('Agent status unavailable')
        }
      )
    },
    failed: (message) => {
      status.set('Disconnected')
      detail.set(message)
    }
  })
  cleanup(connection.close)
  return (
    <View class="flex-1 bg-background justify-center items-center gap-3">
      <Text class="text-3xl font-semibold text-foreground">Sunshine</Text>
      <Text class="text-lg text-foreground">{status()}</Text>
      <Text class="text-sm text-muted-foreground">{detail()}</Text>
      {/* oxlint-disable-next-line react/jsx-no-undef -- If is built into the NSH compiler. */}
      <If when={status() === 'Disconnected'}>
        <Button class="rounded-lg bg-primary px-4 py-2" onPress={connection.retry}>
          <Text class="text-primary-foreground">Retry</Text>
        </Button>
      </If>
    </View>
  )
}
mount(App)
