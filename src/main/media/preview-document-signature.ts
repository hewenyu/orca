import type { FilePreview } from '../../shared/file-preview/file-preview-kind'

export const DOCUMENT_SIGNATURE_PROBE_BYTES = 1024

/**
 * Whether an image preview's first bytes fit its extension: an SVG opens with markup,
 * and a raster image does not. Only catches a mislabel, such as a link to another kind of file.
 */
export function prefixFitsDocumentPreview(preview: FilePreview, prefix: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(prefix)
  const isPdf = head.includes('%PDF-')
  const isMarkup = /^(?:ï»¿)?\s*</.test(head)
  return preview.mimeType === 'image/svg+xml' ? isMarkup : !isPdf && !isMarkup
}
