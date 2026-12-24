import { mainProcessState as state } from '../main-process-state'
import { stopQuitService } from '../quit/quit-service-stop'

let cloudExitCommitted = false

export const isMainProcessCloudFenced = (): boolean => cloudExitCommitted

export function setMainProcessSharedBotHosts(_hosts: unknown): void {}

export function refreshSharedBotHosts(): void {}

export function mainProcessConnectorCloud(): null {
  return null
}

export function fenceMainProcessCloudOnQuit(): void {
  if (cloudExitCommitted) {
    return
  }
  cloudExitCommitted = true
  stopQuitService('phone relay', () => state.core.relayHost?.stop())
}
