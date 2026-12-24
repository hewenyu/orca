export type WebviewDragPassthroughSurface = (passthrough: boolean) => void

const passthroughTokens = new Set<symbol>()
const nativeDragTokens = new Set<symbol>()
const passthroughSurfaces = new Set<WebviewDragPassthroughSurface>()

export function isWebviewDragPassthroughActive(): boolean {
  return passthroughTokens.size > 0
}

export function isWebviewPointerDragPassthroughActive(): boolean {
  return passthroughTokens.size > nativeDragTokens.size
}

export function registerWebviewDragPassthroughSurface(
  surface: WebviewDragPassthroughSurface
): () => void {
  passthroughSurfaces.add(surface)
  return () => {
    passthroughSurfaces.delete(surface)
  }
}

function notifyWebviewDragPassthroughSurfaces(): void {
  const passthrough = isWebviewDragPassthroughActive()
  const notified = Array.from(passthroughSurfaces)
  for (const surface of notified) {
    surface(passthrough)
  }
}

export function acquireWebviewsDragPassthrough({ nativeDrag = false } = {}): () => void {
  const token = Symbol('webview-drag-passthrough')
  let released = false
  passthroughTokens.add(token)
  if (nativeDrag) {
    nativeDragTokens.add(token)
  }
  notifyWebviewDragPassthroughSurfaces()

  return () => {
    if (released) {
      return
    }
    released = true
    passthroughTokens.delete(token)
    nativeDragTokens.delete(token)
    notifyWebviewDragPassthroughSurfaces()
  }
}
