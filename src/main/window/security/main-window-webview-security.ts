import type { BrowserWindow } from 'electron'
import { DOC_PREVIEW_PARTITION } from '../../../shared/document-preview/doc-preview-scheme'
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
import { whenBrowserHubLoaded } from '../../browser/hub/browser-hub-loader'
import type { BrowserWebviewHostPolicy } from './browser-webview-host-policy'

export function installMainWindowWebviewSecurity(
  mainWindow: BrowserWindow,
  { allowBrowsing = true } = {}
): void {
  const host = mainWindow.webContents
  installNativeChatVisualGuestTheme(mainWindow)
  installPrivilegedWindowNavigationPolicy(host)
  // Why: plugin panels are frames of this renderer; same IP-handling fence as doc preview guests.
  host.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  // Install containment before any plugin/chat srcdoc frame is created.
  registerHostFrameNavigationGuard(host)

  let browserPolicy: BrowserWebviewHostPolicy | null = null
  const stopWaiting = whenBrowserHubLoaded((hub) => {
    if (!host.isDestroyed()) {
      browserPolicy = hub.installBrowserWebviewHostPolicy(mainWindow)
    }
  })
  host.once('destroyed', stopWaiting)

  const pluginFrameGuestPreload = join(
    resolveMainBundleDir(__dirname),
    'plugin-frame-guest-preload.js'
  )
  host.on('will-attach-webview', (event, webPreferences, params) => {
    const partition = typeof webPreferences.partition === 'string' ? webPreferences.partition : ''
    // Plugin partitions are their own rule: never a browser guest, never another plugin's origin.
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
    // Document previews still require a matching URL and grant in the existing host policy.
    if ((!allowBrowsing && partition !== DOC_PREVIEW_PARTITION) || !browserPolicy) {
      event.preventDefault()
      return
    }
    browserPolicy.willAttach(event, webPreferences, params)
  })

  host.on('did-attach-webview', (_event, guest) => {
    if (attachPluginFrameGuest(guest, host)) {
      return
    }
    browserPolicy?.didAttach(guest)
  })
}
