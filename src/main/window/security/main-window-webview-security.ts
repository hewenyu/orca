import type * as Preview from './document-preview-host'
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

type DocumentPreview = typeof Preview
type ShortcutSource = Parameters<DocumentPreview['bindDocumentPreview']>[2]
let preview: DocumentPreview | undefined
let shortcuts: ShortcutSource = () => ({})

export function setDocumentPreviewShortcuts(source: ShortcutSource): void {
  shortcuts = source
}

export async function prepareDocumentPreview(): Promise<void> {
  preview ??= await import('./document-preview-host')
}

export function installMainWindowWebviewSecurity(mainWindow: BrowserWindow): void {
  const host = mainWindow.webContents
  installNativeChatVisualGuestTheme(mainWindow)
  installPrivilegedWindowNavigationPolicy(host)
  // Why: plugin panels are frames of this renderer; same IP-handling fence as doc preview guests.
  host.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  // Install containment before any plugin/chat srcdoc frame is created.
  registerHostFrameNavigationGuard(host)

  const hostId = host.id
  const release = (): void => preview?.revokeDocPreviewGrantsForWebContents(hostId)
  host.once('destroyed', release)
  host.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      release()
    }
  })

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
    if (!preview?.admitDocumentPreview(host, webPreferences, params)) {
      event.preventDefault()
    }
  })

  host.on('did-attach-webview', (_event, guest) => {
    if (attachPluginFrameGuest(guest, host)) {
      return
    }
    if (!preview?.bindDocumentPreview(host, guest, shortcuts)) {
      guest.close()
    }
  })
}
