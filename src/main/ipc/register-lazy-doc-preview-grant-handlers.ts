import { BrowserWindow, ipcMain } from 'electron'
import {
  DOC_PREVIEW_AUTHORIZE_DIRECTORY_CHANNEL,
  DOC_PREVIEW_LINK_CLICK_CHANNEL,
  DOC_PREVIEW_MINT_GRANT_CHANNEL,
  DOC_PREVIEW_REVOKE_GRANT_CHANNEL
} from '../../shared/document-preview/doc-preview-scheme'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'
import { ensureDocPreviewWebviewHostPolicy } from '../window/security/main-window-webview-security'

const DOC_PREVIEW_HANDLE_CHANNELS = [
  DOC_PREVIEW_MINT_GRANT_CHANNEL,
  DOC_PREVIEW_REVOKE_GRANT_CHANNEL,
  DOC_PREVIEW_AUTHORIZE_DIRECTORY_CHANNEL
] as const

export function registerLazyDocPreviewGrantHandlers(): void {
  registerLazyIpcHandleGroup(DOC_PREVIEW_HANDLE_CHANNELS, async (ipc) => {
    const { registerDocPreviewGrantHandlers } = await import('./doc-preview-grant-ipc')
    await Promise.all(
      BrowserWindow.getAllWindows().map((win) => ensureDocPreviewWebviewHostPolicy(win))
    )
    registerDocPreviewGrantHandlers(ipc)
  })
  ipcMain.on(DOC_PREVIEW_LINK_CLICK_CHANNEL, (event, url: unknown, modifiers?: unknown) => {
    if (typeof url !== 'string') {
      return
    }
    const sender = event.sender
    void import('../document-preview/doc-preview-guest-policy')
      .then(({ reportDocPreviewLinkClick }) => {
        if (!sender.isDestroyed()) {
          reportDocPreviewLinkClick(sender, url, modifiers)
        }
      })
      .catch(() => {})
  })
}
