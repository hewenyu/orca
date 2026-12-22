import type { AutomationService } from '../automations/automation-service'
import type { createRuntimeAutomationService } from '../automations/runtime-automation-service'

/** What startup, quit and the automation IPC hold of the scheduler. */
export type AutomationServiceHandle = Pick<
  AutomationService,
  'start' | 'stop' | 'externalProbePriority'
>

type ProbePriority = AutomationService['externalProbePriority']

type Options = Parameters<typeof createRuntimeAutomationService>[0]

export function desktopAutomationService(options: Options): AutomationServiceHandle {
  const deferred = new DeferredAutomationService(options)
  options.runtime.deferAutomationService(deferred)
  return deferred
}

class DeferredAutomationService implements AutomationServiceHandle {
  private pending: Promise<void> | undefined
  private unsubscribe: (() => void) | undefined

  constructor(private readonly options: Options) {}
  private service: AutomationService | null = null
  private priority: ProbePriority = null
  private running = false
  private stopped = false

  get externalProbePriority(): ProbePriority {
    return this.priority
  }

  // The IPC installs its probe lease whenever its group registers, before or after the service.
  set externalProbePriority(priority: ProbePriority) {
    this.priority = priority
    if (this.service) {
      this.service.externalProbePriority = priority
    }
  }

  // A run request and the first schedule can arrive together. Only one scheduler may own the store.
  load(): Promise<void> {
    if (this.service || this.stopped) {
      return Promise.resolve()
    }
    this.pending ??= import('../automations/runtime-automation-service')
      .then(({ createRuntimeAutomationService }) => {
        if (!this.stopped) {
          this.attach(createRuntimeAutomationService(this.options))
          this.unsubscribe?.()
          this.unsubscribe = undefined
        }
      })
      .finally(() => {
        this.pending = undefined
      })
    return this.pending
  }

  private attach(service: AutomationService): void {
    this.service = service
    if (this.priority) {
      service.externalProbePriority = this.priority
    }
    if (this.running) {
      service.start()
    }
  }

  start(): void {
    this.running = true
    this.stopped = false
    if (this.service) {
      this.service.start()
      return
    }
    const { store, runtime } = this.options
    const startIfNeeded = () => {
      if (store.listAutomations().length || store.listAutomationRuns().length) {
        void this.load().catch((error: unknown) =>
          console.warn('[automations] Failed to load', error)
        )
      }
    }
    this.unsubscribe ??= runtime.onClientEvent(
      (event) => {
        if (event.type === 'automationsChanged') {
          startIfNeeded()
        }
      },
      { consumesTerminalSideEffects: false }
    )
    startIfNeeded()
  }

  stop(): void {
    this.running = false
    this.stopped = true
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.service?.stop()
  }
}
