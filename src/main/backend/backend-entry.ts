import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  BackendBootstrapSchema,
  BACKEND_CAPABILITIES
} from '../../shared/backend/backend-service-contract'
import { BACKEND_RUNTIME_RPC_LIMITS } from '../../shared/backend/backend-runtime-contract'
import { BackendPortRpc } from '../../shared/backend/backend-port-rpc'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { backendMessagePort, type BackendNativePort } from './backend-message-port'
import { createBackendChildIpcParent, type BackendParentChannel } from './backend-ipc-port'
import { createDesktopBackendEnvironment } from './node-service-environment'
import { BackendDocumentPeers } from './backend-document-peers'
import { BackendServiceLifetime, activateBackendServices } from './service-composition'
import { acquireOrcadInstanceLock } from '../orcad/instance-lock/orcad-instance-lock'
import { OrcadInstanceLockError } from '../orcad/instance-lock/orcad-data-root-privacy'
import { ORCAD_SHUTDOWN_DEADLINE_MS } from '../orcad/host-lifecycle/managed-stop/orcad-stop-deadlines'
import { clearWindowsStdHandleInheritance } from '../startup/windows-startup/windows-std-handle-inheritance'
import { installWindowsIsolatedSpawner } from '../startup/windows-startup/windows-isolated-spawner'
import { dropE2eSpawnLogOutsideE2e } from '../startup/testing/e2e-spawn-log-env'
import { ignoreInheritedWslHostsGateState } from '../../shared/remote-runtime/wsl-hosts/wsl-host-internal-gate'
import type { DesktopBackendRuntimeHost } from './backend-runtime-host'
import { installFatalSignalListenerGuard } from '../crash-reporting/fatal-signal-listener-guard'
import { stripElectronJsFlagsFromExecArgv } from '../worker-threads/strip-electron-js-flags'
import { stripInternalCompileCacheEnv } from '../worker-threads/worker-compile-cache-env'
import { DESKTOP_OWNER_POLL_MS, watchDesktopOwner } from './backend-desktop-owner-watch'

// A fatal V8 trap must crash, never spin on a JS fault-signal listener.
installFatalSignalListenerGuard()
stripElectronJsFlagsFromExecArgv()
stripInternalCompileCacheEnv()
dropE2eSpawnLogOutsideE2e()
clearWindowsStdHandleInheritance()
installWindowsIsolatedSpawner()
ignoreInheritedWslHostsGateState()

const parent: BackendParentChannel | undefined = process.parentPort ?? createBackendChildIpcParent()
if (!parent) {
  throw new Error('Backend must be launched by its desktop supervisor.')
}
const incarnation = randomUUID()
const lifetime = new BackendServiceLifetime()
const abort = new AbortController()
let control: BackendPortRpc | undefined
let runtimeHost: DesktopBackendRuntimeHost | undefined
const documents = new BackendDocumentPeers(incarnation, {
  onAdmit: (binding, send) => runtimeHost!.terminal.onAdmit(binding, send),
  onRetire: (binding, reason) => runtimeHost!.terminal.onRetire(binding, reason),
  closeRetired: (id) => runtimeHost?.terminal.closeRetired(id),
  onStream: (binding, frame) => runtimeHost!.terminal.onStream(binding, frame),
  invoke: (binding, method, params, signal) =>
    runtimeHost!.terminal.invoke(binding, method, params, signal)
})
let stopping: Promise<void> | undefined
let booting = false
let startup: Promise<void> | undefined
// Linux: no bootstrap means main died before sending it, and a leaked IPC fd can hide that.
const bootstrapDeadline =
  process.platform === 'linux'
    ? setTimeout(() => void stop(), ORCAD_SHUTDOWN_DEADLINE_MS * 2)
    : undefined

function stop(): Promise<void> {
  stopping ??= (async () => {
    clearTimeout(bootstrapDeadline)
    const deadline = setTimeout(() => process.exit(1), ORCAD_SHUTDOWN_DEADLINE_MS)
    abort.abort(new Error('Backend is stopping.'))
    documents.closeAll()
    try {
      await startup?.catch(() => {})
      await lifetime.stop()
      parent!.postMessage({ type: 'stopped', incarnation })
      clearTimeout(deadline)
      process.exit(0)
    } catch {
      console.error(`[backend ${incarnation}] Shutdown did not finish cleanly.`)
      process.exit(1)
    }
  })()
  return stopping
}
const requestStop = (): void => void stop()

async function acquireServiceLock(userDataPath: string) {
  // Room for an orphaned holder to notice its desktop is gone and finish stopping.
  const ownerWatchSlack = process.platform === 'linux' ? 2 * DESKTOP_OWNER_POLL_MS : 0
  const deadline = Date.now() + ORCAD_SHUTDOWN_DEADLINE_MS + ownerWatchSlack
  while (!abort.signal.aborted) {
    try {
      return acquireOrcadInstanceLock(join(userDataPath, 'backend-service'), {
        role: 'orcad',
        enforcePrivateDataRoot: false,
        onExclusivityLost: requestStop
      })
    } catch (error) {
      if (
        !(error instanceof OrcadInstanceLockError) ||
        error.code !== 'orcad_instance_lock_held' ||
        Date.now() >= deadline
      ) {
        throw error
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 250))
    }
  }
  throw abort.signal.reason
}

async function bootstrap(raw: unknown, port: BackendNativePort): Promise<void> {
  if (booting) {
    port.close()
    throw new Error('Backend was already bootstrapped.')
  }
  booting = true
  clearTimeout(bootstrapDeadline)
  const config = BackendBootstrapSchema.parse(raw)
  if (
    config.requiredCapabilities.some(
      (capability) => !BACKEND_CAPABILITIES.some((offered) => offered === capability)
    )
  ) {
    throw new Error('Backend contract is unsupported.')
  }
  if (!config.services.includes('runtime')) {
    throw new Error('A local runtime is required.')
  }
  const progress = (stage: string): void => {
    if (!stopping) {
      parent!.postMessage({ type: 'startup-progress', incarnation, stage })
    }
  }
  progress('bootstrap')
  await watchDesktopOwner(config.desktopOwner, () => {
    console.error(`[backend ${incarnation}] Desktop process is gone; stopping.`)
    void stop()
  })
  abort.signal.throwIfAborted()
  const host = createDesktopBackendEnvironment(config)
  setAppEnvironment(host.environment)
  control = new BackendPortRpc(
    backendMessagePort(port),
    incarnation,
    async (method, params, signal) => {
      if (method === 'backend.stop') {
        void stop()
        return null
      }
      if (runtimeHost) {
        return runtimeHost.invokeControl(method, params, signal)
      }
      throw new Error('The desktop runtime is still starting.')
    },
    requestStop,
    undefined,
    { limits: BACKEND_RUNTIME_RPC_LIMITS }
  )
  progress('service-lock')
  const lock = await acquireServiceLock(config.paths.userData)
  // Release only after services and their worker writers have retired.
  lifetime.add(({ failed }) => {
    if (!failed) {
      lock.release()
    }
  })
  abort.signal.throwIfAborted()
  lifetime.add(() => host.runQuitHandlers())
  progress('activate')
  await activateBackendServices({
    supervised: true,
    // Runtime role is supervised via in-flight stall probes + SIGKILL escalation with zero idle timers.
    watchdog: false,
    registerCleanup: (cleanup) => lifetime.add(cleanup),
    activate: async (registerCleanup) => {
      const { startDesktopBackendRuntimeHost } = await import('./backend-runtime-host')
      runtimeHost = await startDesktopBackendRuntimeHost({
        config,
        control: control!,
        abortSignal: abort.signal,
        progress,
        registerCleanup,
        runQuitHandlers: () => host.runQuitHandlers()
      })
    }
  })
  abort.signal.throwIfAborted()
  parent!.postMessage({
    type: 'ready',
    protocol: 1,
    capabilities: BACKEND_CAPABILITIES,
    incarnation,
    build: config.build
  })
}

parent.on('message', (event) => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Only the owning desktop can send parent messages; every consumed field is validated below.
  const message = event.data as {
    type?: unknown
    config?: unknown
    document?: unknown
    reason?: unknown
  }
  const [port, ...surplus] = event.ports
  for (const extra of surplus) {
    extra.close()
  }
  if (message?.type === 'stop') {
    port?.close()
    void stop()
    return
  }
  if (message?.type === 'bootstrap' && port && !stopping) {
    startup = bootstrap(message.config, port)
    void startup.catch((error: unknown) => {
      const code = error instanceof Error && 'code' in error ? ` (${String(error.code)})` : ''
      const reason = error instanceof Error ? error.message : String(error)
      console.error(`[backend ${incarnation}] Startup failed: ${reason}${code}`)
      parent!.postMessage({ type: 'failed', incarnation })
      void stop()
    })
    return
  }
  if (
    message?.type === 'retire' &&
    typeof message.document === 'string' &&
    (message.reason === 'replaced' || message.reason === 'closed')
  ) {
    documents.retire(message.document, message.reason)
    port?.close()
    return
  }
  if (message?.type === 'client' && port && runtimeHost && !stopping) {
    documents.admit(message, backendMessagePort(port), !!runtimeHost)
    return
  }
  port?.close()
})
process.on('SIGTERM', requestStop)
process.on('SIGINT', requestStop)
