import { join } from 'node:path'
import {
  parseDocPreviewUrl,
  DOC_PREVIEW_PARTITION
} from '../../../shared/document-preview/doc-preview-scheme'
import {
  DNS_PREFETCH_DISABLED_ARGUMENT,
  ORCA_BROWSER_GUEST_WEB_PREFERENCES
} from '../../../shared/browser/guest-lifecycle/browser-guest-web-preferences'
import { resolveMainBundleDir } from '../../worker-threads/worker-thread-entry-path'
import { getDocPreviewGrant } from '../../browser/document-preview/doc-preview-grant-registry'
import { docPreviewGrantOwner } from '../../browser/document-preview/doc-preview-grant-owners'
import { installDocPreviewGuestPolicy } from '../../browser/document-preview/doc-preview-guest-policy'
import { attachWorkspaceDocGuestInput } from '../../browser/document-preview/doc-preview-guest-input'
import {
  isDocPreviewSession,
  installDocPreviewProtocolHandler
} from '../../browser/document-preview/doc-preview-protocol'
import { allowPageUnload } from '../../browser/guest-lifecycle/navigation/browser-guest-unload-policy'
import type { KeybindingOverrides } from '../../../shared/keybindings/types'
export { revokeDocPreviewGrantsForWebContents } from '../../browser/document-preview/doc-preview-grant-owners'

export function admitDocumentPreview(
  host: Electron.WebContents,
  webPreferences: Electron.WebPreferences,
  params: Record<string, string>
): boolean {
  if (webPreferences.partition !== DOC_PREVIEW_PARTITION || typeof params.src !== 'string') {
    return false
  }
  const target = parseDocPreviewUrl(params.src)
  if (
    !target ||
    !getDocPreviewGrant(target.grantId) ||
    docPreviewGrantOwner(target.grantId) !== host
  ) {
    return false
  }
  try {
    installDocPreviewProtocolHandler()
  } catch {
    return false
  }
  delete params.preload
  delete params.allowpopups
  Reflect.deleteProperty(webPreferences, 'preloadURL')
  Object.assign(webPreferences, ORCA_BROWSER_GUEST_WEB_PREFERENCES, {
    preload: join(resolveMainBundleDir(__dirname), 'doc-preview-link-preload.js'),
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    enableBlinkFeatures: '',
    disableBlinkFeatures: '',
    webSecurity: true,
    allowRunningInsecureContent: false,
    contextIsolation: true,
    sandbox: true,
    webviewTag: false,
    additionalArguments: [DNS_PREFETCH_DISABLED_ARGUMENT]
  })
  return true
}

export function bindDocumentPreview(
  host: Electron.WebContents,
  guest: Electron.WebContents,
  shortcuts: () => { keybindings?: KeybindingOverrides; floatingWorkspaceShortcutsActive?: boolean }
): boolean {
  if (!isDocPreviewSession(guest.session)) {
    return false
  }
  const dispose = installDocPreviewGuestPolicy(guest, host)
  const disposeInput = attachWorkspaceDocGuestInput({
    guest,
    host,
    hasActiveGrabOp: () => false,
    getKeybindings: () => shortcuts().keybindings,
    getFloatingWorkspaceShortcutsActive: () => shortcuts().floatingWorkspaceShortcutsActive === true
  })
  guest.on('will-prevent-unload', allowPageUnload)
  guest.once('destroyed', () => {
    dispose()
    disposeInput()
  })
  return true
}
