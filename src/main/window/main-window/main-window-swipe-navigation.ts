import type { BrowserWindow } from 'electron'
import {
  canAppHistorySwipe,
  routeHistorySwipe,
  sendHistoryNavigation,
  trackAppHistorySwipeAvailability,
  trackHistorySwipe
} from './history-swipe-tracking'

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
    const direction = swipe === 'left' ? 'back' : 'forward'
    sendHistoryNavigation(host, direction)
  })
}
