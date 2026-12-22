import { clearLiveBrowserUrl } from '../describe-page/live-browser-url-registry'
import {
  moveFocusToRendererBeforeWebviewDetach,
  unregisterPersistentWebview,
  webviewRegistry
} from './webview-registry'

export function closePersistentBrowserPage(browserTabId: string): void {
  const webview = webviewRegistry.get(browserTabId)
  clearLiveBrowserUrl(browserTabId)
  if (!webview) {
    return
  }
  moveFocusToRendererBeforeWebviewDetach(webview)
  webview.remove()
  // The document can have been replaced synchronously during detach.
  if (webviewRegistry.get(browserTabId) === webview) {
    unregisterPersistentWebview(browserTabId)
  }
}
