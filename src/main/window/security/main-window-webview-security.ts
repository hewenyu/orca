import type { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { resolveMainBundleDir } from '../../worker-threads/worker-thread-entry-path'
import { registerHostFrameNavigationGuard } from './host-frame-navigation-guard'
import { installPrivilegedWindowNavigationPolicy } from './privileged-window-navigation'
import { hardenPluginFrameGuestPreferences } from './plugin-frame-guest-preferences'
import { installNativeChatVisualGuestTheme } from '../../host/native-chat-visual-guest-theme'
import {
  admitPluginFrameAttach,
  attachPluginFrameGuest,
  isPluginFramePartition
} from '../../plugins/panels/guest-isolation/plugin-frame-guest-registry'
import { DOC_PREVIEW_PARTITION } from '../../../shared/document-preview/doc-preview-scheme'
import type { BrowserWebviewHostPolicy } from './browser-webview-host-policy'

const docPreviewPolicyByWindow = new WeakMap<BrowserWindow, BrowserWebviewHostPolicy>()

export async function ensureDocPreviewWebviewHostPolicy(
  mainWindow: BrowserWindow
): Promise<BrowserWebviewHostPolicy | null> {
  if (mainWindow.isDestroyed()) {
    return null
  }
  const existing = docPreviewPolicyByWindow.get(mainWindow)
  if (existing) {
    return existing
  }
  const { installBrowserWebviewHostPolicy } = await import('./browser-webview-host-policy')
  if (mainWindow.isDestroyed()) {
    return null
  }
  const policy = installBrowserWebviewHostPolicy(mainWindow)
  docPreviewPolicyByWindow.set(mainWindow, policy)
  return policy
}

export function installMainWindowWebviewSecurity(mainWindow: BrowserWindow): void {
  const host = mainWindow.webContents
  installNativeChatVisualGuestTheme(mainWindow)
  installPrivilegedWindowNavigationPolicy(host)
  host.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  registerHostFrameNavigationGuard(host)

  const pluginFrameGuestPreload = join(
    resolveMainBundleDir(__dirname),
    'plugin-frame-guest-preload.js'
  )
  host.on('will-attach-webview', (event, webPreferences, params) => {
    const partition = typeof webPreferences.partition === 'string' ? webPreferences.partition : ''
    if (isPluginFramePartition(partition)) {
      if (!admitPluginFrameAttach(partition, typeof params.src === 'string' ? params.src : '')) {
        event.preventDefault()
        return
      }
      hardenPluginFrameGuestPreferences(webPreferences, pluginFrameGuestPreload, partition)
      delete params.preload
      delete params.allowpopups
      return
    }
    if (partition === DOC_PREVIEW_PARTITION) {
      const policy = docPreviewPolicyByWindow.get(mainWindow)
      if (!policy) {
        event.preventDefault()
        return
      }
      policy.willAttach(event, webPreferences, params)
      return
    }
    event.preventDefault()
  })

  host.on('did-attach-webview', (_event, guest) => {
    if (attachPluginFrameGuest(guest, host)) {
      return
    }
    docPreviewPolicyByWindow.get(mainWindow)?.didAttach(guest)
  })
}
