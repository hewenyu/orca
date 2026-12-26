// oxlint-disable unicorn/prefer-node-protocol -- NSH provides these native modules only under their bare names.
import { tr } from './i18n/language'
import { readFile } from 'fs/promises'
import * as nativeProcess from 'process'
import { homedir } from 'os'
// oxlint-enable unicorn/prefer-node-protocol
import { connect } from 'websocket'
import { RuntimeRpcClient } from './runtime'

type ChildProcess = {
  on(event: 'exit', callback: (status: { code?: number | null }) => void): void
  on(event: 'stdout', callback: (text: string) => void): void
  kill(): void
}
type Launcher = {
  spawn(command: string, args: string[], options: { lines: true; stdin?: 'pipe' }): ChildProcess
}
function supportsLaunch(api: unknown): api is Launcher {
  return !!api && typeof api === 'object' && 'spawn' in api && typeof api.spawn === 'function'
}

export function preventSleep(started: () => void, stopped: () => void) {
  if (!supportsLaunch(nativeProcess)) {
    throw new Error(tr('Native process launch unavailable'))
  }
  const child = nativeProcess.spawn('sunshine-keep-awake', [], { lines: true, stdin: 'pipe' })
  child.on('stdout', (line) => {
    if (line.trim() === 'ready') {
      started()
    }
  })
  child.on('exit', stopped)
  return () => child.kill()
}
export async function openRuntime() {
  const candidates = [
    `${homedir()}/.sunshine/sunshine-runtime.json`,
    `${homedir()}/.sunshine/orca-runtime.json`,
    `${homedir()}/.sunshine-v2/orca-runtime.json`
  ]
  let meta
  let lastError
  for (const file of candidates) {
    try {
      meta = JSON.parse(await readFile(file, 'utf8'))
      break
    } catch (error) {
      lastError = error
    }
  }
  if (!meta) {
    throw lastError ?? new Error(tr('Missing local endpoint'))
  }
  const published = meta.transports.find((t: { kind: string }) => t.kind === 'websocket')?.endpoint
  if (typeof published !== 'string') {
    throw new Error(tr('Missing local endpoint'))
  }
  const endpoint = published.replace(/^ws:\/\/0\.0\.0\.0:/, 'ws://127.0.0.1:')
  if (
    !/^ws:\/\/127\.0\.0\.1:\d+$/.test(endpoint) ||
    typeof meta.authToken !== 'string' ||
    !meta.authToken
  ) {
    throw new Error(tr('Invalid local endpoint'))
  }
  const socket = await connect(`${endpoint}/local-ws`, {
    headers: { Authorization: `Bearer ${meta.authToken}` }
  })
  return new RuntimeRpcClient(socket)
}

type RuntimeHandlers = {
  connecting: (reconnect: boolean) => void
  connected: (runtime: RuntimeRpcClient, pid: number) => void
  failed: (message: string) => void
}

export function maintainRuntime(handlers: RuntimeHandlers) {
  let closed = false
  let connecting = false
  let client: RuntimeRpcClient | undefined
  let child: ChildProcess | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let exitCode: number | null | undefined
  let failures = 0
  let hasConnected = false
  function launch() {
    exitCode = undefined
    if (!supportsLaunch(nativeProcess)) {
      throw new Error(tr('Native process launch is unavailable.'))
    }
    const proc = nativeProcess.spawn('sunshine-headless-daemon', [], { lines: true })
    child = proc
    proc.on('exit', (exit) => {
      if (child === proc) {
        child = undefined
        exitCode = exit.code
      }
    })
  }
  function reconnect(runtime: RuntimeRpcClient) {
    if (!closed && client === runtime) {
      client = undefined
      handlers.connecting(true)
      retryTimer = setTimeout(start, 400)
    }
  }
  async function start() {
    if (closed || client || connecting) {
      return
    }
    connecting = true
    handlers.connecting(hasConnected || failures > 0)
    let launched = false
    const until = Date.now() + 60000
    try {
      while (!closed && Date.now() < until) {
        let runtime: RuntimeRpcClient
        try {
          runtime = await openRuntime()
        } catch {
          if (closed) {
            return
          }
          if (!child && !launched) {
            launch()
            launched = true
          } else if (launched && !child && exitCode !== 3) {
            throw new Error(
              tr('Daemon stopped during startup. Check the daemon build and profile.')
            )
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 250))
          continue
        }
        if (closed) {
          return runtime.close()
        }
        client = runtime
        try {
          const info = await runtime.call('status.get', {}, 10000)
          if (
            !info ||
            typeof info !== 'object' ||
            !('pid' in info) ||
            typeof info.pid !== 'number'
          ) {
            throw new Error(tr('Invalid daemon status'))
          }
          if (!closed) {
            runtime.onDisconnect = () => reconnect(runtime)
            hasConnected = true
            handlers.connected(runtime, info.pid)
            failures = 0
          }
          return
        } catch (error) {
          client = undefined
          runtime.close()
          throw error
        }
      }
      throw new Error(tr('Daemon startup timed out'))
    } catch (error) {
      if (!closed) {
        failures++
        handlers.failed(error instanceof Error ? error.message : 'Cannot start daemon')
        if (failures < 3) {
          retryTimer = setTimeout(start, 1000 * failures)
        }
      }
    } finally {
      connecting = false
    }
  }
  void start()
  return {
    retry: () => {
      clearTimeout(retryTimer)
      failures = 0
      client?.close()
      client = undefined
      void start()
    },
    close: () => {
      closed = true
      clearTimeout(retryTimer)
      client?.close()
      child?.kill()
    }
  }
}
