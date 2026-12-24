import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

export class WslHookRelayManager {
  setManagedHookSettingsResolver(_resolver: () => GlobalSettings | null): void {}
  resumeStoppedRelays(): void {}
  disposeAll(_options?: { permanent?: boolean }): void {}
  ensureForDistro(_distro: string | null, ..._rest: unknown[]): void {}
  getClaudeAgentView(_distro: string | null): { pluginDir: string; configDir: string } | null {
    return null
  }
  getGuestEndpointFilePath(_distro: string | null): string | null {
    return null
  }
  getGuestAgentPath(_distro: string | null, _agent?: string): string | null {
    return null
  }
  getHookEnv(_distro: string | null): Record<string, string> {
    return {}
  }
  getManagedPluginEnv(_distro: string | null, _agents?: unknown): Record<string, string> {
    return {}
  }
  getOpenCodeOverlayDir(_distro: string | null, ..._rest: unknown[]): string | null {
    return null
  }
  getPiExtensionDir(_distro: string | null): string | null {
    return null
  }
}

export const wslHookRelayManager = new WslHookRelayManager()
