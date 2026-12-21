import { KeybindingService } from '../../keybindings/keybinding-service'
import { getUnavailableKeybindingActionIds } from '../../../shared/keybindings/keybinding-feature-gates'
import { setAgentBrowserUseEnabledResolver } from '../../browser/browser-team-policy'
import { setGiteaApiBaseUrlResolver } from '../../gitea/auth-config'
import { whenBrowserHubLoaded } from '../../browser/hub/browser-hub-loader'
import type { DesktopCore } from '../../core-desktop/desktop-core'
import type { Store } from '../../persistence/loading-store/store'
import { areFloatingWorkspaceShortcutsActive } from '../../../shared/settings/floating-workspace-cohort'
import { createDesktopOrcaAccountService } from '../desktop-orca-account-service'
import { installGoogleConnect } from '../../google/google-connect-slot'
import { setBotToolSignInBrowser } from '../../bots/tool-oauth/bot-tool-sign-in-browser-slot'

export type DesktopAccountServiceDeps = {
  store: Store
  homePath: string
  openExternal: (url: string) => Promise<void>
}

export function initializeMainProcessAccountServices(
  core: DesktopCore,
  { store, homePath, openExternal }: DesktopAccountServiceDeps
): void {
  core.orcaAccount = createDesktopOrcaAccountService(openExternal)
  installGoogleConnect(async () => {
    const { GoogleConnect } = await import('../../google/google-connect')
    return new GoogleConnect({ openBrowser: openExternal })
  })
  setBotToolSignInBrowser(openExternal)
  core.keybindings = new KeybindingService({
    homePath,
    getLegacyOverrides: () => store.getSettings().keybindings,
    legacyTabSwitchDefaults: store.getSettings().tabSwitchKeybindingSeed === 'legacy',
    legacySearchDefaults:
      (process.platform === 'darwin'
        ? store.getSettings().searchKeybindingSeed
        : store.getSettings().nonMacSearchKeybindingSeed) === 'legacy',
    getFloatingWorkspaceShortcutsActive: () =>
      areFloatingWorkspaceShortcutsActive(store.getSettings()),
    getUnavailableActionIds: () => getUnavailableKeybindingActionIds(store.getSettings())
  })
  // Map first, then the predicate committed with it, so guests never pair a stale map with it.
  whenBrowserHubLoaded(({ browserManager }) =>
    browserManager.setSettingsResolver(() => ({
      keybindings: core.keybindings?.getOverrides(),
      floatingWorkspaceShortcutsActive:
        core.keybindings?.committedFloatingWorkspaceShortcutsActive()
    }))
  )
  setAgentBrowserUseEnabledResolver(() => false)
  setGiteaApiBaseUrlResolver(() => store.getSettings().giteaApiBaseUrl)
}
