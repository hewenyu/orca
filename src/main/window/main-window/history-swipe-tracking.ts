import { systemPreferences } from 'electron'
import {
  HISTORY_SWIPE_AVAILABILITY_CHANNEL,
  HISTORY_SWIPE_GESTURE_CHANNEL,
  HISTORY_SWIPE_LOCK_CHANNEL,
  HISTORY_SWIPE_WHEEL_CHANNEL,
  HistorySwipeGesture,
  readHistorySwipeAvailability,
  readHistorySwipeWheel,
  type HistorySwipeAvailability,
  type HistorySwipeDirection,
  type HistorySwipeIndicatorState,
  type HistorySwipeUpdate
} from '../../../shared/history-swipe/history-swipe-gesture'
import { onMacTrackpadPhase } from './macos-trackpad-lift'

const appHistoryAvailability = new WeakMap<Electron.WebContents, HistorySwipeAvailability>()

export function canAppHistorySwipe(
  renderer: Electron.WebContents | null | undefined,
  direction: HistorySwipeDirection
): boolean {
  const availability = renderer ? appHistoryAvailability.get(renderer) : undefined
  if (!availability) {
    return true
  }
  return availability[direction]
}

export function trackAppHistorySwipeAvailability(host: Electron.WebContents): () => void {
  if (process.platform !== 'darwin') {
    return () => {}
  }
  const onMessage = (event: Electron.IpcMainEvent, channel: string, ...args: unknown[]): void => {
    if (
      channel !== HISTORY_SWIPE_AVAILABILITY_CHANNEL ||
      host.isDestroyed() ||
      !host.mainFrame ||
      event.senderFrame !== host.mainFrame
    ) {
      return
    }
    const availability = readHistorySwipeAvailability(args[0])
    if (availability) {
      appHistoryAvailability.set(host, availability)
    }
  }
  const onNavigation = (
    details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>
  ): void => {
    if (details.isMainFrame && !details.isSameDocument) {
      appHistoryAvailability.delete(host)
    }
  }
  host.on('ipc-message', onMessage)
  host.on('did-start-navigation', onNavigation)
  return () => {
    appHistoryAvailability.delete(host)
    if (!host.isDestroyed()) {
      host.off('ipc-message', onMessage)
      host.off('did-start-navigation', onNavigation)
    }
  }
}

export function sendHistoryNavigation(
  renderer: Electron.WebContents | null | undefined,
  direction: HistorySwipeDirection
): void {
  if (!renderer || renderer.isDestroyed()) {
    return
  }
  renderer.send('ui:worktreeHistoryNavigate', direction)
}

export function routeHistorySwipe(
  renderer: Electron.WebContents | null | undefined,
  update: HistorySwipeUpdate
): void {
  if (!renderer || renderer.isDestroyed()) {
    return
  }
  const indicator: HistorySwipeIndicatorState | null =
    update.kind === 'progress'
      ? {
          direction: update.direction,
          progress: update.progress,
          browserPageId: null
        }
      : null
  renderer.send('ui:historySwipe', indicator)
  if (update.kind === 'commit') {
    sendHistoryNavigation(renderer, update.direction)
  }
}

export function trackHistorySwipe({
  contents,
  isSuppressed,
  canNavigate = () => true,
  onUpdate
}: {
  contents: Electron.WebContents
  isSuppressed: () => boolean
  canNavigate?: (direction: HistorySwipeDirection) => boolean
  onUpdate: (update: HistorySwipeUpdate) => void
}): () => void {
  if (process.platform !== 'darwin') {
    return () => {}
  }
  const gesture = new HistorySwipeGesture()
  let touchActive = false
  let scrollAwaitingTouch = false
  let armed = false
  let locked = false

  const disarm = (): void => {
    if (armed && !contents.isDestroyed()) {
      contents.send(HISTORY_SWIPE_GESTURE_CHANNEL, null)
    }
    armed = false
    locked = false
    scrollAwaitingTouch = false
  }

  const arm = (): void => {
    if (
      !contents.isDestroyed() &&
      !isSuppressed() &&
      systemPreferences.isSwipeTrackingFromScrollEventsEnabled()
    ) {
      armed = true
      contents.send(HISTORY_SWIPE_GESTURE_CHANNEL, gesture.begin())
    }
  }

  const settle = (update: HistorySwipeUpdate | null): void => {
    if (update) {
      onUpdate(update.kind === 'commit' && isSuppressed() ? { kind: 'cancel' } : update)
    }
  }

  const release = (): void => {
    disarm()
    settle(gesture.release())
  }

  const end = (): void => {
    disarm()
    settle(gesture.end())
  }

  const cancel = (): void => {
    touchActive = false
    disarm()
    if (gesture.end()) {
      onUpdate({ kind: 'cancel' })
    }
  }

  const offPhase = onMacTrackpadPhase((phase) => {
    if (phase === 'begin') {
      touchActive = true
      if (scrollAwaitingTouch) {
        scrollAwaitingTouch = false
        arm()
      }
    } else if (phase === 'cancel') {
      cancel()
    } else {
      touchActive = false
      release()
    }
  })
  if (!offPhase) {
    return () => {}
  }

  const onInput = (_event: Electron.Event, input: Electron.InputEvent): void => {
    if (input.type === 'gestureScrollBegin') {
      const hadTouch = touchActive
      touchActive = false
      end()
      if (hadTouch) {
        arm()
      } else if (!isSuppressed()) {
        scrollAwaitingTouch = true
      }
    } else if (input.type === 'gestureScrollEnd') {
      end()
    }
  }

  const onNavigation = (
    details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>
  ): void => {
    if (details.isMainFrame && !details.isSameDocument) {
      cancel()
    }
  }

  const onWheel = (event: Electron.IpcMainEvent, channel: string, ...args: unknown[]): void => {
    if (channel !== HISTORY_SWIPE_WHEEL_CHANNEL) {
      return
    }
    if (contents.isDestroyed()) {
      cancel()
      return
    }
    if (!contents.mainFrame || event.senderFrame !== contents.mainFrame) {
      return
    }
    const wheel = readHistorySwipeWheel(args[0])
    if (!wheel) {
      return
    }
    if (isSuppressed()) {
      cancel()
      return
    }
    const update = gesture.record(wheel)
    if (update?.kind === 'progress' && !locked) {
      if (canNavigate(update.direction)) {
        locked = true
        contents.send(HISTORY_SWIPE_LOCK_CHANNEL, wheel.gestureId)
      } else {
        disarm()
        gesture.end()
        return
      }
    }
    if (!gesture.isDeciding) {
      disarm()
    }
    if (update) {
      onUpdate(update)
    }
  }

  contents.on('input-event', onInput)
  contents.on('blur', cancel)
  contents.on('ipc-message', onWheel)
  contents.on('did-start-navigation', onNavigation)
  contents.once('destroyed', cancel)

  return () => {
    cancel()
    offPhase()
    if (!contents.isDestroyed()) {
      contents.off('input-event', onInput)
      contents.off('blur', cancel)
      contents.off('ipc-message', onWheel)
      contents.off('did-start-navigation', onNavigation)
      contents.off('destroyed', cancel)
    }
  }
}
