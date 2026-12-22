import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { tryFocusActiveBrowserAddressBar } from '@/components/browser-pane/assemble-chrome/address-bar/focus-active-browser-address-bar'
import { runBuiltInOrReplacement } from '@/lib/plugins/commands/plugin-command-replacements'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { showTerminalShortcutCaptureNotification } from '@/lib/notifications/terminal-shortcut-capture-notification'
import { TOGGLE_FLOATING_TERMINAL_EVENT } from '@/components/floating-terminal/workspace/floating-workspace-open-intent'
import { isFloatingWorkspacePanelFocused } from '@/components/floating-terminal/workspace/floating-workspace-terminal-actions'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { reconcileAppRailPreview } from '@/store/slices/ui/app-rail-preview-preferences'
import { useAppStore } from '../../store/index'
import { showWorkspaceListThen } from '../../components/app-rail/app-rail-navigation'
import { openPluginInstallLink } from '../../store/plugins/navigation/plugin-preview-request'
import { emitProviderAccountOrderChanged } from '@/lib/provider-account-order-window-event'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

export function openSettingsFromShortcut(): void {
  useAppStore.getState().openSettingsPage()
}

export function toggleLeftSidebarFromShortcut(): void {
  runBuiltInOrReplacement('sidebar.left.toggle', () => {
    if (!showWorkspaceListThen(useAppStore)) {
      useAppStore.getState().toggleSidebar()
    }
  })
}

export function toggleRightSidebarFromShortcut(options?: {
  preferBrowserAddressBar?: boolean
}): void {
  const store = useAppStore.getState()
  if (options?.preferBrowserAddressBar && tryFocusActiveBrowserAddressBar(store)) {
    return
  }
  if (!canShowRightSidebarForView(store.activeView)) {
    return
  }
  runBuiltInOrReplacement('sidebar.right.toggle', () => store.toggleRightSidebar())
}

export function toggleWorktreePaletteFromShortcut(options?: { openOnly?: boolean }): void {
  const store = useAppStore.getState()
  if (store.activeModal === 'worktree-palette') {
    if (!options?.openOnly) {
      store.closeModal()
    }
    return
  }
  store.openModal('worktree-palette', {
    floatingWorkspaceFocused: isFloatingWorkspacePanelFocused()
  })
}

export function toggleFloatingTerminalFromShortcut(): void {
  window.dispatchEvent(new CustomEvent(TOGGLE_FLOATING_TERMINAL_EVENT))
}

export function registerSettingsAndSidebarIpcBridge(unsubs: (() => void)[]): void {
  unsubs.push(window.api.ui.onOpenSettings(openSettingsFromShortcut))
  // Why: a tray "Settings…" click can fire before this attaches; consume any queued intent (?. guards stale preload).
  void window.api.ui
    .consumePendingOpenSettings?.()
    .then((open) => {
      if (open) {
        useAppStore.getState().openSettingsPage()
      }
    })
    .catch(() => {})

  unsubs.push(window.api.ui.onOpenPluginInstallLink?.(openPluginInstallLink) ?? (() => {}))
  const pendingPluginLink = window.api.ui.consumePendingPluginInstallLink?.()
  if (pendingPluginLink && typeof pendingPluginLink.then === 'function') {
    void pendingPluginLink
      .then((link) => {
        if (link) {
          openPluginInstallLink(link)
        }
      })
      .catch(() => {})
  }

  // Why: View > Appearance toggles settings in main and broadcasts; merge into the store for an immediate re-render.
  unsubs.push(
    window.api.settings.onChanged((updates) => {
      const store = useAppStore.getState()
      if (!store.settings) {
        return
      }
      const { worktreeVisibilityDefaults, ...activeOwnerUpdates } = updates
      const settingsUpdates = store.settings.activeRuntimeEnvironmentId
        ? activeOwnerUpdates
        : updates
      useAppStore.setState({
        ...(store.appRailPreview
          ? {
              appRailPreview: reconcileAppRailPreview(store, store.appRailPreview, settingsUpdates)
                .appRailPreview
            }
          : {}),
        settings: {
          ...store.settings,
          ...settingsUpdates,
          notifications: {
            ...store.settings.notifications,
            ...updates.notifications
          }
        },
        ...(worktreeVisibilityDefaults
          ? {
              worktreeVisibilityDefaultsByHost: {
                ...store.worktreeVisibilityDefaultsByHost,
                local: worktreeVisibilityDefaults
              }
            }
          : {})
      })
      if ('providerAccountOrder' in updates) {
        emitProviderAccountOrderChanged(LOCAL_EXECUTION_HOST_ID)
      }
      if ('worktreeVisibilityDefaults' in updates) {
        void store.fetchAllWorktrees({ visibilityOwnerHostId: 'local' })
      }
    })
  )

  // Why: UI view-state is shared with mobile via ui.set; re-hydrate so mobile changes reflect live in the desktop sidebar.
  unsubs.push(
    window.api.ui.onStateChanged((ui) => {
      useAppStore
        .getState()
        .hydratePersistedUI(!isMainWindow() ? { ...ui, activeView: 'terminal' } : ui, 'sync')
    })
  )

  if (window.api.keybindings) {
    unsubs.push(
      window.api.keybindings.onChanged((snapshot) => {
        useAppStore.getState().setKeybindingSnapshot(snapshot)
      })
    )
  }

  unsubs.push(window.api.ui.onToggleLeftSidebar(toggleLeftSidebarFromShortcut))
  unsubs.push(window.api.ui.onToggleRightSidebar(toggleRightSidebarFromShortcut))
  unsubs.push(window.api.ui.onToggleWorktreePalette(toggleWorktreePaletteFromShortcut))
  unsubs.push(window.api.ui.onToggleFloatingTerminal(toggleFloatingTerminalFromShortcut))

  if (window.api.ui.onTerminalShortcutCaptured) {
    unsubs.push(
      window.api.ui.onTerminalShortcutCaptured(({ actionId }) => {
        showTerminalShortcutCaptureNotification({
          actionId,
          platform: getShortcutPlatform(),
          keybindings: useAppStore.getState().keybindings
        })
      })
    )
  }
}
