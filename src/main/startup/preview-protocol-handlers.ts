import { protocol } from 'electron'
import { MEDIA_PREVIEW_SCHEME } from '../../shared/file-preview/media-preview-scheme'

/** Default-session preview schemes; DOC_PREVIEW_SCHEME registers lazily on first preview grant/attach. */
export function installPreviewProtocolHandlers(): void {
  protocol.handle(MEDIA_PREVIEW_SCHEME, async (request) => {
    const { handleMediaPreviewRequest } = await import('../media/media-preview-protocol')
    return handleMediaPreviewRequest(request)
  })
}
