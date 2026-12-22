import { app, ipcMain, type IpcMainEvent, type UtilityProcess, type WebContents } from 'electron'
import type { BackendPortRpc } from '../../shared/backend/backend-port-rpc'
import {
  BACKEND_PORT_REQUEST,
  BACKEND_STALL_REPORT,
  type BackendConnectionState
} from '../../shared/backend/backend-service-contract'
import { ManagedOrcadEventWindow } from '../managed-server/lifecycle/orcad-managed-event-window'
import { ORCAD_SHUTDOWN_DEADLINE_MS } from '../orcad/host-lifecycle/managed-stop/orcad-stop-deadlines'
import { backendDocumentRole, listBackendWindows } from './backend-desktop-capabilities'
import { BackendDocumentPortBroker } from './backend-document-port-broker'
import {
  backendRoleMessages,
  createConnectionStateTracker,
  type BackendSupervisorOptions
} from './backend-supervisor-state'

export { captureBackendBootstrap } from './backend-bootstrap'
export type { BackendSupervisorOptions } from './backend-supervisor-state'
import { capturedBootstrap } from './backend-bootstrap'
import { spawnBackendChild } from './backend-supervisor-child'

/** In-flight RPC stall timeout; no timer runs while the backend is idle. */
export const BACKEND_RPC_STALL_TIMEOUT_MS = 30_000

export class BackendSupervisor {
  private child: UtilityProcess | null = null
  private control: BackendPortRpc | null = null
  private ready: Promise<void> | null = null
  private disposeFailedStartup?: () => boolean
  private desiredRunning = true
  private stopChild: ((deadlineMs: number) => Promise<void>) | null = null
  private restartTimer: ReturnType<typeof setTimeout> | undefined
  private readonly failures = new ManagedOrcadEventWindow(5 * 60_000, Date.now)
  private incarnation: string | undefined
  private readonly documents: BackendDocumentPortBroker
  private readonly connectionTracker: ReturnType<typeof createConnectionStateTracker>
  private stopping?: Promise<void>

  private readonly retireRenderer = (_event: unknown, contents: WebContents): void =>
    this.documents.retireContents(contents.id)

  private readonly onStallReport = (event: IpcMainEvent): void => {
    if (this.desiredRunning && backendDocumentRole(event.sender) !== null) {
      this.control?.probeLiveness()
    }
  }

  constructor(private readonly options?: BackendSupervisorOptions) {
    if (!capturedBootstrap) {
      throw new Error('Backend paths were not captured during preflight.')
    }
    this.documents = new BackendDocumentPortBroker({
      tracksTerminalWindows: true,
      isDesiredRunning: () => this.desiredRunning,
      onDocumentRetired: (id, reason) => {
        this.child?.postMessage({ type: 'retire', document: id, reason })
      },
      acquireReady: (admittedPurpose) => ({
        ready: admittedPurpose === 'recovery' ? this.ready : this.ensureReady(true),
        child: this.child
      }),
      getCurrentChild: () => this.child,
      getIncarnation: () => this.incarnation,
      listBroadcastTargets: options?.listTrustedWindows ?? (() => listBackendWindows(true))
    })
    this.connectionTracker = createConnectionStateTracker(
      () => this.desiredRunning,
      (connected, unavailable) => this.documents.notifyConnectionChanged(connected, unavailable),
      options?.listTrustedWindows ?? (() => listBackendWindows(false))
    )
    app.on('render-process-gone', this.retireRenderer)
    ipcMain.on?.(BACKEND_STALL_REPORT, this.onStallReport)
    ipcMain.handle(BACKEND_PORT_REQUEST, (event, token: unknown, purpose: unknown = 'demand') =>
      this.documents.handlePortRequest(event, token, purpose)
    )
    void this.ensureReady(false).catch(() => {})
  }

  getConnectionState = (): BackendConnectionState => this.connectionTracker.current
  onConnectionStateChanged = (listener: (state: BackendConnectionState) => void): (() => void) =>
    this.connectionTracker.onChange(listener)
  restart = (): Promise<void> => this.ensureReady(true)

  /** Forwards a runtime call without resetting crash backoff or bypassing the give-up cap. */
  callRuntimeControl = (
    method: string,
    params: unknown,
    signal?: AbortSignal,
    options?: { idleExempt?: boolean }
  ): Promise<unknown> => this.invokeControl(method, params, signal, false, options)
  callControl = (method: string, params: unknown, signal?: AbortSignal): Promise<unknown> =>
    this.invokeControl(method, params, signal, true)
  private async invokeControl(
    method: string,
    params: unknown,
    signal: AbortSignal | undefined,
    ensureStart: boolean,
    options?: { idleExempt?: boolean }
  ): Promise<unknown> {
    const ready = ensureStart ? this.ensureReady(true) : this.ready
    const control = this.control
    if (!ready) {
      throw new Error(backendRoleMessages().disconnected)
    }
    await ready
    if (!this.desiredRunning || !control || this.control !== control) {
      throw new Error(backendRoleMessages().disconnected)
    }
    return await control.call(method, params, signal, options)
  }

  private clearChildState(): void {
    this.child = this.control = this.ready = this.stopChild = null
    this.incarnation = this.disposeFailedStartup = undefined
  }

  stop(): Promise<void> {
    this.stopping ??= (async () => {
      this.desiredRunning = false
      app.off('render-process-gone', this.retireRenderer)
      clearTimeout(this.restartTimer)
      this.restartTimer = undefined
      const stopChild = this.stopChild
      this.connectionTracker.dispose()
      this.documents.retireAll()
      ipcMain.off?.(BACKEND_STALL_REPORT, this.onStallReport)
      ipcMain.removeHandler(BACKEND_PORT_REQUEST)
      await stopChild?.(ORCAD_SHUTDOWN_DEADLINE_MS + 1_000)
    })()
    return this.stopping
  }

  private scheduleRestart(): void {
    const recentFailures = this.failures.recent('backend').length
    const maxRestarts = this.options?.maxRestartsInWindow ?? 3
    if (!this.desiredRunning || recentFailures >= maxRestarts) {
      return
    }
    const timer = setTimeout(
      () => {
        if (this.restartTimer === timer) {
          this.restartTimer = undefined
          void this.ensureReady(false).catch(() => {})
        }
      },
      (this.options?.restartBaseDelayMs ?? 250) * 2 ** recentFailures
    )
    this.restartTimer = timer
  }

  private async ensureReady(explicit: boolean): Promise<void> {
    if (!this.desiredRunning) {
      throw new Error('Yueban IDE is shutting down.')
    }
    if (explicit && this.disposeFailedStartup && !this.disposeFailedStartup()) {
      throw new Error(
        'Previous Yueban IDE backend process is still shutting down. Try again shortly.'
      )
    }
    if (this.ready) {
      return this.ready
    }
    if (explicit) {
      this.failures.forget('backend')
      clearTimeout(this.restartTimer)
      this.restartTimer = undefined
    }
    if (this.failures.recent('backend').length >= (this.options?.maxRestartsInWindow ?? 3)) {
      throw new Error(backendRoleMessages().startFailed)
    }
    const spawned = spawnBackendChild({
      options: this.options,
      stallTimeoutMs: this.options?.stallTimeoutMs ?? BACKEND_RPC_STALL_TIMEOUT_MS,
      startupTimeoutMs: this.options?.startupProgressTimeoutMs ?? ORCAD_SHUTDOWN_DEADLINE_MS * 2,
      killExitGraceMs: this.options?.killExitGraceMs ?? ORCAD_SHUTDOWN_DEADLINE_MS,
      isCurrent: (candidate) => this.child === candidate,
      isDesiredRunning: () => this.desiredRunning,
      onDisposer: (candidate, ready, dispose) => {
        if (this.child === candidate && this.ready === ready) {
          this.disposeFailedStartup = () => (dispose() ? (this.clearChildState(), true) : false)
        }
      },
      onReady: (candidate, incarnation) => {
        if (this.child === candidate) {
          this.incarnation = incarnation
          this.connectionTracker.update(
            { connected: true, unavailable: false, phase: 'ready', incarnation },
            true
          )
        }
      },
      onExited: (candidate) => this.handleChildExit(candidate)
    })
    this.child = spawned.child
    this.control = spawned.control
    this.ready = spawned.ready
    this.stopChild = spawned.stop
    const phase = this.connectionTracker.current.phase
    if (phase === 'stopped' || phase === 'unavailable') {
      this.connectionTracker.update(
        { connected: false, unavailable: false, phase: 'starting', incarnation: null },
        false
      )
    }
    return spawned.ready
  }

  private handleChildExit(candidate: UtilityProcess): void {
    if (this.child !== candidate) {
      return
    }
    this.control?.close()
    this.clearChildState()
    if (this.desiredRunning) {
      this.failures.record('backend')
    }
    const unavailable =
      this.desiredRunning &&
      this.failures.recent('backend').length >= (this.options?.maxRestartsInWindow ?? 3)
    const willRestart = this.desiredRunning && !unavailable
    const phase = !this.desiredRunning
      ? 'stopped'
      : unavailable
        ? 'unavailable'
        : willRestart
          ? 'reconnecting'
          : 'stopped'
    this.connectionTracker.update({ connected: false, unavailable, phase, incarnation: null }, true)
    this.scheduleRestart()
  }
}
