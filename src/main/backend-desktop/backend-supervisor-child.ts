import { MessageChannelMain, utilityProcess, type UtilityProcess } from 'electron'
import { recordDurableCrashBreadcrumb } from '../crash-reporting/breadcrumbs/durable-crash-breadcrumb'
import { BackendPortRpc } from '../../shared/backend/backend-port-rpc'
import { BACKEND_UTILITY_PROCESS_NAME } from '../../shared/backend/backend-service-contract'
import { BACKEND_RUNTIME_RPC_LIMITS } from '../../shared/backend/backend-runtime-contract'
import { backendMessagePort } from '../backend/backend-message-port'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import {
  createBackendDesktopCapabilities,
  forceKillBackendPid,
  isBackendProcessAlive,
  isBackendReadyMessage,
  isBackendStartupProgressMessage,
  stopBackendUtilityChild,
  terminateBackendChild,
  type BackendChildMessage
} from './backend-desktop-capabilities'
import { sendBackendBootstrap } from './backend-bootstrap'
import { withInheritedWorkerCompileCacheEnv } from '../worker-threads/worker-compile-cache-env'
import {
  backendRoleMessages,
  createChildExitWatcher,
  createResettableTimer,
  type BackendSupervisorOptions
} from './backend-supervisor-state'

export function spawnBackendChild(args: {
  options?: BackendSupervisorOptions
  stallTimeoutMs: number
  startupTimeoutMs: number
  killExitGraceMs: number
  isCurrent: (child: UtilityProcess) => boolean
  isDesiredRunning: () => boolean
  onDisposer: (child: UtilityProcess, ready: Promise<void>, dispose: () => boolean) => void
  onReady: (child: UtilityProcess, incarnation: string) => void
  onExited: (child: UtilityProcess) => void
}) {
  const msg = backendRoleMessages()
  const { port1, port2 } = new MessageChannelMain()
  const entry = resolveWorkerThreadEntryPath(
    currentWorkerEntryLayout(__dirname),
    'backend-entry.js'
  )
  const child = utilityProcess.fork(entry, [], {
    serviceName: BACKEND_UTILITY_PROCESS_NAME,
    execArgv: ['--js-flags=--max-semi-space-size=8'],
    ...withInheritedWorkerCompileCacheEnv(),
    stdio: ['ignore', 'ignore', 'pipe']
  })
  let isReady = false,
    settled = false,
    disposed = false,
    exitHandled = false
  let incarnation: string | undefined
  let childPid = child.pid
  let closeOwnerWatch: (() => void) | undefined
  let settleExit!: () => void
  let failed!: (error: Error) => void
  const exited = new Promise<void>((resolve) => {
    settleExit = resolve
  })
  const exitWatcher = createChildExitWatcher({
    getPid: () => childPid,
    isCurrent: () => args.isCurrent(child),
    isAlive: args.options?.isProcessAlive ?? isBackendProcessAlive,
    forceKill: args.options?.forceKillPid ?? forceKillBackendPid,
    killChild: () => terminateBackendChild(child, control),
    killExitGraceMs: args.killExitGraceMs,
    killConfirmMs: args.options?.killConfirmMs ?? 250,
    onConfirmedDead: () => finalizeExit(null)
  })
  const killAndWatch = (): void => {
    if (args.isCurrent(child)) {
      terminateBackendChild(child, control)
      exitWatcher.armFallback()
    }
  }
  const clearAll = (): void => (startupTimer.clear(), exitWatcher.clear(), closeOwnerWatch?.())
  const startupTimer = createResettableTimer(
    args.startupTimeoutMs,
    () => (failed(new Error(msg.unavailableTimeout)), killAndWatch())
  )
  const control = new BackendPortRpc(
    backendMessagePort(port1),
    'desktop',
    createBackendDesktopCapabilities(undefined, args.options?.onRuntimeControl),
    undefined,
    undefined,
    {
      limits: args.options?.rpcLimits ?? BACKEND_RUNTIME_RPC_LIMITS,
      stallTimeoutMs: args.stallTimeoutMs,
      probeTimeoutMs: args.options?.probeTimeoutMs,
      onStall: () => {
        if (args.isDesiredRunning() && isReady) {
          killAndWatch()
        }
      }
    }
  )
  child.once('spawn', () => {
    childPid = child.pid
    if (!args.isCurrent(child) || !args.isDesiredRunning()) {
      child.kill()
    }
  })
  const finalizeExit = (code: number | null): void => {
    if (exitHandled) {
      return
    }
    exitHandled = true
    clearAll()
    const expected = disposed || !args.isDesiredRunning()
    recordDurableCrashBreadcrumb('backend_process_exited', {
      pid: childPid ?? null,
      incarnation: incarnation ?? null,
      exitCode: code,
      expected
    })
    failed(new Error(msg.disconnected))
    args.onExited(child)
    settleExit()
  }
  const ready = new Promise<void>((resolve, reject) => {
    failed = (error) => {
      if (settled) {
        return
      }
      settled = true
      startupTimer.clear()
      args.onDisposer(child, ready, () =>
        exitWatcher.ensureDeadForRetry()
          ? ((disposed = true), clearAll(), terminateBackendChild(child, control), true)
          : false
      )
      reject(error)
    }
    child.on('message', (message: BackendChildMessage) => {
      if (!args.isCurrent(child) || settled || !args.isDesiredRunning()) {
        return
      }
      if (isBackendStartupProgressMessage(message)) {
        incarnation = message.incarnation
        startupTimer.arm()
      } else if (isBackendReadyMessage(message)) {
        isReady = true
        incarnation = message.incarnation
        settled = true
        startupTimer.clear()
        control.notePeerActivity()
        args.onReady(child, incarnation)
        resolve()
      } else if (message.type === 'failed') {
        failed(new Error(msg.startFailed))
        killAndWatch()
      }
    })
  })
  startupTimer.arm()
  child.stderr?.on('data', (chunk: Buffer) =>
    console.warn(`[backend] ${chunk.toString().slice(0, 16_384)}`)
  )
  child.on('error', () => (failed(new Error(msg.startFailed)), killAndWatch()))
  child.once('exit', (code) => finalizeExit(code))
  closeOwnerWatch = sendBackendBootstrap(child, port2, () => args.isCurrent(child))
  const stop = (deadlineMs: number): Promise<void> =>
    stopBackendUtilityChild({
      child,
      control,
      closeOwnerWatch,
      exited,
      isCurrentChild: args.isCurrent,
      deadlineMs
    })
  return { child, control, ready, exited, stop }
}
