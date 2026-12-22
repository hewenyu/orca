import type { BrowserWindow } from 'electron'
import {
  canAppHistorySwipe,
  routeHistorySwipe,
  sendHistoryNavigation,
  trackAppHistorySwipeAvailability,
  trackHistorySwipe
} from '../../browser/guest-lifecycle/input/history-swipe-tracking'

// Leave gestures over plugin and document guests to the guest.
const HOVERED_PAGE_PROBE = `document.querySelector('webview:hover') !== null`

/**
 * Two-finger swipes over the IDE step workspace history (pages handle their own swipes).
 * The native `swipe` event covers three-finger page swipes and devices that emit it.
 */
export function installMainWindowSwipeNavigation(mainWindow: BrowserWindow): void {
  if (process.platform !== 'darwin') {
    return
  }
  const host = mainWindow.webContents
  const cleanupAvailability = trackAppHistorySwipeAvailability(host)
  const cleanupSwipe = trackHistorySwipe({
    contents: host,
    isSuppressed: () => false,
    canNavigate: (direction) => canAppHistorySwipe(host, direction),
    onUpdate: (update) => routeHistorySwipe(host, update)
  })
  mainWindow.once('closed', () => {
    cleanupSwipe()
    cleanupAvailability()
  })
  mainWindow.on('swipe', (_event, swipe: string) => {
    if (swipe !== 'left' && swipe !== 'right') {
      return
    }
    if (host.isDestroyed()) {
      return
    }
    // Electron emits 'left' for NSEvent deltaX == 1.0 (Back in WebKit/Safari) and 'right' for -1.0.
    const direction = swipe === 'left' ? 'back' : 'forward'
    host.executeJavaScript(HOVERED_PAGE_PROBE).then(
      (hovered: unknown) => {
        if (hovered === false) {
          sendHistoryNavigation(host, direction)
        }
      },
      () => {}
    )
  })
}
