import type { BrowserWindow, WebContents } from 'electron'
import { isNativeUpdateInstallUnderWay } from '../../updater/updater-service-slot'
import { safelyRevealWindow } from '../../window/activation/focus-existing-window'
import { focusedFullWindow, mainWindow, windowOfSender } from '../../window/app-window-registry'
import { quitTeardownStartGate } from '../quit/quit-teardown-start-gate'

function resolveMenuTargetRenderer(targetWindow?: BrowserWindow | null): WebContents | undefined {
  if (isNativeUpdateInstallUnderWay() || quitTeardownStartGate.hasStarted()) {
    return undefined
  }
  const invokingWindow = targetWindow && !targetWindow.isDestroyed() ? targetWindow : undefined
  const isCompanion =
    invokingWindow && windowOfSender(invokingWindow.webContents)?.trust === 'companion'
  if (invokingWindow && !isCompanion) {
    return invokingWindow.webContents
  }
  const fallback = focusedFullWindow()?.window ?? mainWindow()
  if (!fallback) {
    return undefined
  }
  // Why: companion windows, browser popups, and windowless menu clicks need a full window.
  safelyRevealWindow(fallback)
  return fallback.webContents
}

export function sendOpenFeatureTour(targetWindow?: BrowserWindow | null): void {
  resolveMenuTargetRenderer(targetWindow)?.send('ui:openFeatureTour')
}

export function sendOpenSetupGuide(targetWindow?: BrowserWindow | null): void {
  resolveMenuTargetRenderer(targetWindow)?.send('ui:openSetupGuide')
}

export function sendOpenCrashReport(targetWindow?: BrowserWindow | null): void {
  resolveMenuTargetRenderer(targetWindow)?.send('ui:openCrashReport')
}

export function sendOpenWorktreePalette(targetWindow?: BrowserWindow | null): void {
  resolveMenuTargetRenderer(targetWindow)?.send('ui:toggleWorktreePalette', { openOnly: true })
}
