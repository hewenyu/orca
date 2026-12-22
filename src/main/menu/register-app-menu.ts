import { BrowserWindow, Menu, app, shell } from 'electron'
import { PROJECT_GUIDE_URL } from '../../shared/yueban'
import { getEffectiveKeybindingsForAction } from '../../shared/keybindings/effective'
import type { KeybindingActionId, KeybindingOverrides } from '../../shared/keybindings/types'
import { translateMain } from '../i18n/main-i18n'
import { createAppMenuSelectionItem, resolveNativeEditTarget } from './app-menu-selection-item'
import { createAppMenuQuitItems, type AppMenuQuitHandlers } from './app-menu-quit-item'
import { createAppMenuReloadAndDevToolsItems } from './app-menu-reload-devtools-items'
import { appMenuShortcutHint } from './app-menu-shortcut-hint'
import { labeledAppMenuRole } from './labeled-app-menu-role'
import { sendAppMenuPasteRequest } from '../window/editing/app-menu-paste-request'
import { createAppWindowMenu, type AppWindowMenuState } from './app-menu-window'

export type AppearanceMenuState = {
  showTasksButton: boolean
  showAutomationsButton: boolean
  showTitlebarAppName: boolean
  statusBarVisible: boolean
}

export type AppearanceMenuKey = keyof AppearanceMenuState

export function getNextDefaultOnAppearanceSettingValue(current: boolean | undefined): boolean {
  return !(current !== false)
}

type RegisterAppMenuOptions = AppMenuQuitHandlers & {
  onOpenSettings: () => void
  onOpenWorktreePalette: (window?: Electron.BaseWindow | null) => void
  onBeforeReload?: (options: { ignoreCache: boolean; webContentsId: number }) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onToggleLeftSidebar: () => void
  onToggleRightSidebar: () => void
  onToggleAppearance: (key: AppearanceMenuKey) => void
  getAppearanceState: () => AppearanceMenuState
  getWindowMenuState?: () => AppWindowMenuState
  getKeybindings?: () => KeybindingOverrides | undefined
  toggleFocusedPageDevTools?: (
    focused: Electron.WebContents,
    window: Electron.BrowserWindow | null
  ) => boolean
  // app.name stays stable for Keychain; menus use the per-branch development label.
  appMenuLabel?: string
}

function buildAndApplyMenu(options: RegisterAppMenuOptions): void {
  const {
    onOpenSettings,
    onOpenWorktreePalette,
    onBeforeReload,
    onZoomIn,
    onZoomOut,
    onZoomReset,
    onToggleLeftSidebar,
    onToggleRightSidebar,
    onToggleAppearance,
    getAppearanceState,
    getKeybindings
  } = options

  const isMac = process.platform === 'darwin'
  const appearance = getAppearanceState()
  const actionBindings = (actionId: KeybindingActionId): readonly string[] =>
    getEffectiveKeybindingsForAction(actionId, process.platform, getKeybindings?.())
  const shortcutHint = (label: string, actionId: KeybindingActionId) =>
    appMenuShortcutHint(label, actionBindings(actionId), process.platform)

  const settingsItem: Electron.MenuItemConstructorOptions = {
    ...shortcutHint(translateMain('menu.settings', 'Settings'), 'app.settings'),
    click: () => onOpenSettings()
  }

  const macAppMenu: Electron.MenuItemConstructorOptions = {
    label: options.appMenuLabel ?? app.name,
    submenu: [
      labeledAppMenuRole('about', 'menu.about', 'About Yueban IDE'),
      settingsItem,
      { type: 'separator' },
      labeledAppMenuRole('services', 'menu.services', 'Services'),
      { type: 'separator' },
      labeledAppMenuRole('hide', 'menu.hide', 'Hide Yueban IDE'),
      labeledAppMenuRole('hideOthers', 'menu.hideOthers', 'Hide Others'),
      labeledAppMenuRole('unhide', 'menu.unhide', 'Show All'),
      { type: 'separator' },
      ...createAppMenuQuitItems(options, options.appMenuLabel ?? app.name)
    ]
  }

  const fileMenu: Electron.MenuItemConstructorOptions = {
    label: translateMain('menu.file', 'File'),
    submenu: [settingsItem, { type: 'separator' }, ...createAppMenuQuitItems(options)]
  }

  // Keep menu hints while non-macOS Ctrl+Z/Ctrl+Y reach focused terminal or DOM controls.
  const undoRedoOptions: Electron.MenuItemConstructorOptions = isMac
    ? {}
    : { registerAccelerator: false }
  const editMenu: Electron.MenuItemConstructorOptions = {
    label: translateMain('menu.edit', 'Edit'),
    submenu: [
      { role: 'undo', label: translateMain('menu.undo', 'Undo'), ...undoRedoOptions },
      { role: 'redo', label: translateMain('menu.redo', 'Redo'), ...undoRedoOptions },
      { type: 'separator' },
      labeledAppMenuRole('cut', 'menu.cut', 'Cut'),
      createAppMenuSelectionItem({
        action: 'copy',
        label: translateMain('menu.copy', 'Copy'),
        isMac
      }),
      {
        label: translateMain('menu.paste', 'Paste'),
        accelerator: 'CmdOrCtrl+V',
        click: () => {
          // Electron paste cannot resolve ownership among Orca terminal/chat surfaces.
          const focusedWindow = BrowserWindow.getFocusedWindow()
          if (focusedWindow) {
            // Focused DevTools must own paste over the renderer's last-focused terminal (#16285).
            const nativeTarget = resolveNativeEditTarget(focusedWindow)
            if (nativeTarget) {
              return nativeTarget.paste()
            }
            sendAppMenuPasteRequest(focusedWindow.webContents)
            return
          }

          // Native macOS panels leave no focused BrowserWindow; preserve first-responder Cmd+V.
          if (isMac) {
            Menu.sendActionToFirstResponder('paste:')
          }
        }
      },
      createAppMenuSelectionItem({
        action: 'select-all',
        label: translateMain('menu.selectAll', 'Select All'),
        isMac
      })
    ]
  }

  // Electron menus are not reactive; rebuild after appearance settings change.
  const appearanceSubmenu: Electron.MenuItemConstructorOptions = {
    label: translateMain('menu.appearance', 'Appearance'),
    submenu: [
      {
        // Display hints only: native accelerators bypass markdown bold handling and renderer-owned sidebar state.
        ...shortcutHint(
          translateMain('menu.toggleLeftSidebar', 'Toggle Left Sidebar'),
          'sidebar.left.toggle'
        ),
        click: () => onToggleLeftSidebar()
      },
      {
        ...shortcutHint(
          translateMain('menu.toggleRightSidebar', 'Toggle Right Sidebar'),
          'sidebar.right.toggle'
        ),
        click: () => onToggleRightSidebar()
      },
      {
        label: translateMain('menu.showStatusBar', 'Show Status Bar'),
        type: 'checkbox',
        checked: appearance.statusBarVisible,
        click: () => onToggleAppearance('statusBarVisible')
      },
      { type: 'separator' },
      {
        label: translateMain('menu.showTasksButton', 'Show Tasks Button'),
        type: 'checkbox',
        checked: appearance.showTasksButton,
        click: () => onToggleAppearance('showTasksButton')
      },
      {
        label: translateMain('menu.showAutomationsButton', 'Show Automations Button'),
        type: 'checkbox',
        checked: appearance.showAutomationsButton,
        click: () => onToggleAppearance('showAutomationsButton')
      },
      {
        label: translateMain('menu.showTitlebarAppName', 'Show Titlebar App Name'),
        type: 'checkbox',
        checked: appearance.showTitlebarAppName,
        click: () => onToggleAppearance('showTitlebarAppName')
      }
    ]
  }

  const viewMenu: Electron.MenuItemConstructorOptions = {
    label: translateMain('menu.view', 'View'),
    submenu: [
      ...createAppMenuReloadAndDevToolsItems({
        forceReloadBindings: actionBindings('app.forceReload'),
        onBeforeReload,
        toggleFocusedPageDevTools: options.toggleFocusedPageDevTools
      }),
      { type: 'separator' },
      {
        ...shortcutHint(translateMain('menu.resetSize', 'Reset Size'), 'zoom.reset'),
        click: () => onZoomReset()
      },
      {
        ...shortcutHint(translateMain('menu.zoomIn', 'Zoom In'), 'zoom.in'),
        click: () => onZoomIn()
      },
      {
        ...shortcutHint(translateMain('menu.zoomOut', 'Zoom Out'), 'zoom.out'),
        click: () => onZoomOut()
      },
      { type: 'separator' },
      {
        // Native accelerators would bypass the renderer's overlay mutual-exclusion handling.
        ...shortcutHint(
          translateMain('menu.openWorktreePalette', 'Open Worktree Palette'),
          'worktree.palette'
        ),
        click: (_menuItem, window) => onOpenWorktreePalette(window)
      },
      { type: 'separator' },
      labeledAppMenuRole('togglefullscreen', 'menu.toggleFullScreen', 'Toggle Full Screen'),
      { type: 'separator' },
      appearanceSubmenu
    ]
  }

  const windowMenu = createAppWindowMenu(
    translateMain('menu.window', 'Window'),
    isMac,
    options.getWindowMenuState?.()
  )

  const helpMenu: Electron.MenuItemConstructorOptions = {
    label: translateMain('menu.help', 'Help'),
    submenu: [
      {
        label: translateMain('yueban.guide', 'Getting started'),
        click: () => void shell.openExternal(PROJECT_GUIDE_URL)
      },
      ...(isMac
        ? []
        : ([
            { type: 'separator' },
            labeledAppMenuRole('about', 'menu.about', 'About Yueban IDE')
          ] satisfies Electron.MenuItemConstructorOptions[]))
    ]
  }

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [macAppMenu] : []),
    ...(isMac ? [] : [fileMenu]),
    editMenu,
    viewMenu,
    windowMenu,
    helpMenu
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

let lastRegisterOptions: RegisterAppMenuOptions | null = null

export function registerAppMenu(options: RegisterAppMenuOptions): void {
  lastRegisterOptions = options
  buildAndApplyMenu(options)
}

/** Rebuild from the latest options because Electron does not reactively update checked state. */
export function rebuildAppMenu(): void {
  if (lastRegisterOptions) {
    buildAndApplyMenu(lastRegisterOptions)
  }
}
