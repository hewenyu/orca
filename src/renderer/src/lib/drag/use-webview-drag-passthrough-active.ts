import { useSyncExternalStore } from 'react'
import {
  isWebviewDragPassthroughActive,
  isWebviewPointerDragPassthroughActive,
  registerWebviewDragPassthroughSurface
} from './webview-drag-passthrough'

function subscribe(onStoreChange: () => void): () => void {
  return registerWebviewDragPassthroughSurface(onStoreChange)
}

export function useWebviewDragPassthroughActive(
  enabled = true,
  { ignoreNativeDrags = false } = {}
): boolean {
  const readActive = ignoreNativeDrags
    ? isWebviewPointerDragPassthroughActive
    : isWebviewDragPassthroughActive
  return useSyncExternalStore(
    enabled ? subscribe : subscribeNever,
    enabled ? readActive : readInactive,
    () => false
  )
}

const subscribeNever = (): (() => void) => () => {}
const readInactive = (): boolean => false
