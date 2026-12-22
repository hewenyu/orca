import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => null },
  app: { focus: vi.fn(), isReady: () => true },
  clipboard: { writeText: vi.fn() },
  dialog: { showMessageBox: vi.fn() }
}))

import { mainProcessState } from '../main-process-state'
import { quitTeardownStartGate } from '../quit/quit-teardown-start-gate'
import { registerAppWindow, resetAppWindowRegistryForTests } from '../../window/app-window-registry'
import { setMainWindowOpener, showMainWindowFromTray } from './main-window-actions'

function setMainWindow(window: BrowserWindow | null): void {
  resetAppWindowRegistryForTests()
  if (window) {
    registerAppWindow(window, { kind: 'main', restore: 'own' })
  }
}

function createFakeWindow(): {
  window: BrowserWindow
  show: ReturnType<typeof vi.fn>
  showInactive: ReturnType<typeof vi.fn>
  focus: ReturnType<typeof vi.fn>
  restore: ReturnType<typeof vi.fn>
  send: ReturnType<typeof vi.fn>
} {
  const show = vi.fn()
  const showInactive = vi.fn()
  const focus = vi.fn()
  const restore = vi.fn()
  const send = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements the BrowserWindow surface exercised by main-window-actions
  const window = {
    isDestroyed: () => false,
    isMinimized: () => false,
    isVisible: () => false,
    isAlwaysOnTop: () => false,
    show,
    showInactive,
    focus,
    restore,
    once: vi.fn(),
    webContents: { id: 1, send, isDestroyed: () => false, once: vi.fn() }
  } as unknown as BrowserWindow
  return { window, show, showInactive, focus, restore, send }
}

describe('main-window-actions quit guards', () => {
  let openWindow: ReturnType<typeof vi.fn<() => BrowserWindow>>

  beforeEach(() => {
    vi.stubEnv('ORCA_BACKGROUND_LAUNCH', '')
    vi.stubEnv('ORCA_ORCAD_SIDECAR', '')
    vi.stubEnv('ORCA_E2E_HEADLESS', '')
    quitTeardownStartGate.resetForTests()
    setMainWindow(null)
    mainProcessState.isQuitting = false
    openWindow = vi.fn<() => BrowserWindow>(() => createFakeWindow().window)
    setMainWindowOpener(openWindow)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    quitTeardownStartGate.resetForTests()
    setMainWindow(null)
  })

  it('does not reveal or reopen a window from tray after quit teardown has started', () => {
    const fake = createFakeWindow()
    setMainWindow(fake.window)
    quitTeardownStartGate.tryStart({ preventDefault: () => {} })

    showMainWindowFromTray()
    expect(fake.show).not.toHaveBeenCalled()
    expect(fake.showInactive).not.toHaveBeenCalled()

    setMainWindow(null)
    showMainWindowFromTray()
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('reveals an existing window and opens one when not quitting', () => {
    const fake = createFakeWindow()
    setMainWindow(fake.window)

    showMainWindowFromTray()
    expect(fake.show.mock.calls.length + fake.showInactive.mock.calls.length).toBeGreaterThan(0)

    setMainWindow(null)
    showMainWindowFromTray()
    expect(openWindow).toHaveBeenCalledTimes(1)
  })
})
