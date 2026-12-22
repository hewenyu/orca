import { focusedFullWindow, type AppWindowKind } from '../app-window-registry'
import { appWindowList } from './app-window-list-coordinator'
import type { WindowListUIStore } from './window-list-metadata'

/** Only main, project, and bot windows render the status bar; workspace and tab windows omit it. */
export function windowSupportsStatusBar(kind: AppWindowKind): boolean {
  return kind === 'main' || kind === 'project' || kind === 'bot'
}

/** Focused full window's effective status bar visibility for the native Appearance menu checkbox. */
export function isFocusedWindowStatusBarVisible(
  mainStatusBarVisible: boolean,
  windowUIStore: Pick<WindowListUIStore, 'get'> = appWindowList.ui
): boolean {
  const focusedKey = focusedFullWindow()?.windowKey
  const focusedStatusBar = focusedKey ? windowUIStore.get(focusedKey)?.statusBarVisible : undefined
  return (focusedStatusBar ?? mainStatusBarVisible) !== false
}
