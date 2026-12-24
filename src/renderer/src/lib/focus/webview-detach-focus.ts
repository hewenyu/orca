function moveFocusToRendererIfWebviewOwnsFocus(webview: Electron.WebviewTag): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false
  }
  const activeElement = document.activeElement as HTMLElement | null
  if (!activeElement) {
    return false
  }
  if (webview === activeElement || webview.contains(activeElement)) {
    activeElement.blur?.()
    window.focus()
    return true
  }
  return false
}

export function moveFocusToRendererBeforeFocusedWebviewHidden(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }
  const activeElement = document.activeElement as HTMLElement | null
  if (activeElement && activeElement.tagName.toLowerCase() === 'webview') {
    activeElement.blur?.()
    window.focus()
  }
}

export function moveFocusToRendererBeforeWebviewDetach(webview: Electron.WebviewTag): void {
  moveFocusToRendererIfWebviewOwnsFocus(webview)
}
