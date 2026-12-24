import { app, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { resolveMainBundleDir } from '../../worker-threads/worker-thread-entry-path'
import {
  DNS_PREFETCH_DISABLED_ARGUMENT,
  ORCA_BROWSER_GUEST_WEB_PREFERENCES
} from '../../../shared/browser/guest-lifecycle/browser-guest-web-preferences'
import {
  DOC_PREVIEW_PARTITION,
  parseDocPreviewUrl
} from '../../../shared/document-preview/doc-preview-scheme'
import { setDocPreviewFailureSink } from '../../document-preview/doc-preview-failure-notice'
import {
  getDocPreviewGrant,
  revokeAllDocPreviewGrants
} from '../../document-preview/doc-preview-grant-registry'
import { revokeDocPreviewGrantsForWebContents } from '../../document-preview/doc-preview-grant-owners'
import { installDocPreviewGuestPolicy } from '../../document-preview/doc-preview-guest-policy'
import {
  installDocPreviewProtocolHandler,
  isDocPreviewSession
} from '../../document-preview/doc-preview-protocol'

function isAdmissibleDocPreviewAttach(partition: string, src: string): boolean {
  if (partition !== DOC_PREVIEW_PARTITION) {
    return false
  }
  const target = parseDocPreviewUrl(src)
  return target !== null && getDocPreviewGrant(target.grantId) !== null
}

let activeWebviewHostCount = 0

export type BrowserWebviewHostPolicy = {
  willAttach(
    event: Electron.Event,
    webPreferences: Electron.WebPreferences,
    params: Record<string, string>
  ): void
  didAttach(guest: Electron.WebContents): void
}

export function installBrowserWebviewHostPolicy(
  mainWindow: BrowserWindow
): BrowserWebviewHostPolicy {
  if (activeWebviewHostCount === 0) {
    revokeAllDocPreviewGrants()
  }
  activeWebviewHostCount += 1
  const mainWebContentsId = mainWindow.webContents.id
  mainWindow.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      revokeDocPreviewGrantsForWebContents(mainWebContentsId)
    }
  })
  mainWindow.webContents.on('destroyed', () => {
    revokeDocPreviewGrantsForWebContents(mainWebContentsId)
    activeWebviewHostCount = Math.max(0, activeWebviewHostCount - 1)
    if (activeWebviewHostCount === 0) {
      setDocPreviewFailureSink(null)
      revokeAllDocPreviewGrants()
    }
  })

  const mainBundleDir = resolveMainBundleDir(__dirname)
  const docPreviewLinkPreload = join(mainBundleDir, 'doc-preview-link-preload.js')

  const willAttach: BrowserWebviewHostPolicy['willAttach'] = (event, webPreferences, params) => {
    const src = typeof params.src === 'string' ? params.src : ''
    const partition = typeof webPreferences.partition === 'string' ? webPreferences.partition : ''
    if (!isAdmissibleDocPreviewAttach(partition, src)) {
      event.preventDefault()
      return
    }
    if (app.isReady()) {
      try {
        installDocPreviewProtocolHandler()
      } catch {
        event.preventDefault()
        return
      }
    }
    delete params.preload
    webPreferences.preload = docPreviewLinkPreload
    delete (webPreferences as Record<string, unknown>).preloadURL
    delete webPreferences.additionalArguments
    webPreferences.nodeIntegration = false
    webPreferences.nodeIntegrationInSubFrames = false
    webPreferences.enableBlinkFeatures = ''
    webPreferences.disableBlinkFeatures = ''
    webPreferences.webSecurity = true
    webPreferences.allowRunningInsecureContent = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    Object.assign(webPreferences, ORCA_BROWSER_GUEST_WEB_PREFERENCES)
    webPreferences.additionalArguments = [DNS_PREFETCH_DISABLED_ARGUMENT]
    webPreferences.partition = partition
  }

  const didAttach = (guest: Electron.WebContents): void => {
    if (isDocPreviewSession(guest.session)) {
      setDocPreviewFailureSink(mainWindow.webContents)
      installDocPreviewGuestPolicy(guest, mainWindow.webContents)
    }
  }

  return { willAttach, didAttach }
}
