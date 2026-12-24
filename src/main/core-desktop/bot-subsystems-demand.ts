import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  DeferredAutomationService,
  type AutomationServiceHandle
} from './deferred-automation-service'

export async function profileUsesBotSubsystems(_store: Partial<Store>): Promise<boolean> {
  return false
}

export async function loadBotSubsystemsForProfile(
  _store: Partial<Store>,
  _always: boolean
): Promise<void> {}

export function demandBotSubsystemsIfSignedIn(): void {}

export function desktopAutomationService(
  runtime: OrcaRuntimeService,
  _options: unknown
): AutomationServiceHandle {
  const deferred = new DeferredAutomationService()
  runtime.deferAutomationService(deferred)
  return deferred
}
