import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { wslHookRelayManager, type WslHookRelayManager } from './wsl-hook-relay-manager'

export function setWslHookRelaySettingsResolver(_resolver: () => GlobalSettings | null): void {}

export function getLoadedWslHookRelayManager(): WslHookRelayManager | null {
  return null
}

export function resumeLoadedWslHookRelays(): void {}

export function disposeLoadedWslHookRelays(_options?: { permanent?: boolean }): void {}

export function loadWslHookRelayManager(): Promise<WslHookRelayManager> {
  return Promise.resolve(wslHookRelayManager)
}

export async function awaitWslAgentPluginGuestReadiness(_args: unknown): Promise<void> {}
