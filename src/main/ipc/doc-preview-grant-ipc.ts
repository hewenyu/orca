import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import {
  buildDocPreviewUrl,
  DOC_PREVIEW_AUTHORIZE_DIRECTORY_CHANNEL,
  DOC_PREVIEW_LINK_CLICK_CHANNEL,
  DOC_PREVIEW_MINT_GRANT_CHANNEL,
  DOC_PREVIEW_REVOKE_GRANT_CHANNEL
} from '../../shared/document-preview/doc-preview-scheme'
import { reportDocPreviewLinkClick } from '../document-preview/doc-preview-guest-policy'
import {
  authorizeDocPreviewDirectory,
  mintDocPreviewGrant,
  revokeDocPreviewGrant,
  type DocPreviewOwner
} from '../document-preview/doc-preview-grant-registry'
import { trackDocPreviewGrantOwner } from '../document-preview/doc-preview-grant-owners'
import { installDocPreviewProtocolHandler } from '../document-preview/doc-preview-protocol'
import { isFullTrustRendererSender } from './renderer-requests/main-renderer-sender-trust'

export type DocPreviewGrantRequest = {
  owner: DocPreviewOwner
  requestBase: string
  root: string
  entryRelativePath: string
  browserPageId: string
  wake?: boolean
}

export type DocPreviewGrantResult = { grantId: string; url: string }

function isValidGrantRequest(request: DocPreviewGrantRequest): boolean {
  if (!request.requestBase.trim() || !request.root.trim() || !request.entryRelativePath.trim()) {
    return false
  }
  if (typeof request.browserPageId !== 'string' || !request.browserPageId.trim()) {
    return false
  }
  return Boolean(
    request.owner.kind === 'runtime' &&
    request.owner.environmentId.trim() &&
    request.owner.worktreeSelector.trim() &&
    request.owner.worktreeRoot.trim()
  )
}

export function registerDocPreviewGrantHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle(
    DOC_PREVIEW_MINT_GRANT_CHANNEL,
    (event, request: DocPreviewGrantRequest): DocPreviewGrantResult => {
      if (!isFullTrustRendererSender(event.sender)) {
        throw new Error('Untrusted document preview grant request')
      }
      if (!isValidGrantRequest(request)) {
        throw new Error('Invalid document preview grant request')
      }
      installDocPreviewProtocolHandler()
      const grant = mintDocPreviewGrant({
        owner: request.owner,
        requestBase: request.requestBase,
        root: request.root,
        entryRelativePath: request.entryRelativePath,
        browserPageId: request.browserPageId,
        wake: request.wake === true
      })
      trackDocPreviewGrantOwner(grant.id, event.sender.id)
      return {
        grantId: grant.id,
        url: buildDocPreviewUrl(grant.id, grant.entryRelativePath)
      }
    }
  )

  ipc.handle(DOC_PREVIEW_REVOKE_GRANT_CHANNEL, (event, grantId: string): boolean =>
    isFullTrustRendererSender(event.sender) ? revokeDocPreviewGrant(grantId) : false
  )

  ipc.handle(
    DOC_PREVIEW_AUTHORIZE_DIRECTORY_CHANNEL,
    (event, grantId: unknown, relativePath: unknown): boolean =>
      isFullTrustRendererSender(event.sender) &&
      typeof grantId === 'string' &&
      typeof relativePath === 'string' &&
      authorizeDocPreviewDirectory(grantId, relativePath)
  )

  if (ipc === ipcMain) {
    ipcMain.on(DOC_PREVIEW_LINK_CLICK_CHANNEL, (event, url: unknown, modifiers?: unknown) => {
      if (typeof url === 'string') {
        reportDocPreviewLinkClick(event.sender, url, modifiers)
      }
    })
  }
}
