import { KeybindingService } from '../keybindings/keybinding-service'
import { getUnavailableKeybindingActionIds } from '../../shared/keybindings/keybinding-feature-gates'
import { setAgentBrowserUseEnabledResolver } from '../browser/browser-team-policy'
import { setGiteaApiBaseUrlResolver } from '../gitea/auth-config'
import { setDocumentPreviewShortcuts } from '../window/security/main-window-webview-security'
import type { DesktopCore } from '../core-desktop/desktop-core'
import type { Store } from '../persistence/loading-store/store'
import { areFloatingWorkspaceShortcutsActive } from '../../shared/settings/floating-workspace-cohort'

export type DesktopKeybindingDeps = {
  store: Store
  homePath: string
}

export function initializeDesktopKeybindings(
  core: DesktopCore,
  { store, homePath }: DesktopKeybindingDeps
): void {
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
  setDocumentPreviewShortcuts(() => ({
    keybindings: core.keybindings?.getOverrides(),
    floatingWorkspaceShortcutsActive: core.keybindings?.committedFloatingWorkspaceShortcutsActive()
  }))
  setAgentBrowserUseEnabledResolver(() => false)
  setGiteaApiBaseUrlResolver(() => store.getSettings().giteaApiBaseUrl)
}
