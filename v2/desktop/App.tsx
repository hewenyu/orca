import { cleanup, mount, signal, Text, View } from 'nsh'
// oxlint-disable unicorn/prefer-node-protocol -- NSH provides these native modules only under their bare names.
import { readFile } from 'fs/promises'
import { spawn, type ChildProcess } from 'process'
import { homedir } from 'os'
// oxlint-enable unicorn/prefer-node-protocol
import { connect } from 'websocket'
import { RuntimeRpcClient } from './runtime'

async function openRuntime() {
  const file = `${homedir()}/.sunshine-v2/orca-runtime.json`
  const meta = JSON.parse(await readFile(file, 'utf8'))
  const published = meta.transports.find((t: { kind: string }) => t.kind === 'websocket')?.endpoint
  if (typeof published !== 'string') {
    throw new Error('Missing local endpoint')
  }
  const endpoint = published.replace(/^ws:\/\/0\.0\.0\.0:/, 'ws://127.0.0.1:')
  if (!/^ws:\/\/127\.0\.0\.1:\d+$/.test(endpoint) || !meta.authToken) {
    throw new Error('Invalid local endpoint')
  }
  const socket = await connect(`${endpoint}/local-ws`, {
    headers: { Authorization: `Bearer ${meta.authToken}` }
  })
  return new RuntimeRpcClient(socket)
}

function App() {
  const status = signal('Connecting…')
  const detail = signal('')
  let client: RuntimeRpcClient | undefined
  let child: ChildProcess | undefined
  let disposed = false
  async function start() {
    try {
      return await openRuntime()
    } catch {
      if (disposed) {
        throw new Error('Closed')
      }
      child = spawn('sunshine-headless-daemon', [], { lines: true })
      const launched = child
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Daemon startup timed out')), 60000)
        launched.on('stdout', (line) => {
          if (line.startsWith('{')) {
            clearTimeout(timer)
            resolve()
          }
        })
        launched.on('exit', () => {
          clearTimeout(timer)
          reject(new Error('Daemon stopped during startup'))
        })
      })
      return openRuntime()
    }
  }
  cleanup(() => {
    disposed = true
    client?.close()
    child?.kill()
  })
  function failed(error: unknown) {
    if (!disposed) {
      status.set('Disconnected')
      detail.set(error instanceof Error ? error.message : 'Connection failed')
    }
  }
  void start()
    .then(async (runtime) => {
      if (disposed) {
        return runtime.close()
      }
      client = runtime
      runtime.onDisconnect = failed
      const info = await runtime.call('status.get')
      if (!info || typeof info !== 'object' || !('pid' in info) || typeof info.pid !== 'number') {
        throw new Error('Invalid daemon status')
      }
      const pid = info.pid
      runtime.subscribe(
        'agentStatus.subscribe',
        {},
        (value) => {
          if (value && typeof value === 'object' && 'rows' in value && Array.isArray(value.rows)) {
            status.set('Connected')
            detail.set(`PID ${pid}   ·   Agent sessions ${value.rows.length}`)
          }
        },
        failed
      )
    })
    .catch(failed)
  return (
    <View class="flex-1 bg-background justify-center items-center gap-3">
      <Text class="text-3xl font-semibold text-foreground">Sunshine</Text>
      <Text class="text-lg text-foreground">{status()}</Text>
      <Text class="text-sm text-muted-foreground">{detail()}</Text>
    </View>
  )
}
mount(App)
