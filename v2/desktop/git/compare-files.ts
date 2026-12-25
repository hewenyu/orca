import { tr } from '../i18n/language'
import { record } from '../shell/records'
export type Comparison = {
  path: string
  original: string
  modified: string
  binary: boolean
  image?: string
}
export function comparison(item: { path: string }, data: unknown): Comparison {
  if (
    !record(data) ||
    typeof data.originalContent !== 'string' ||
    typeof data.modifiedContent !== 'string'
  ) {
    throw new Error(tr('Unable to compare {{path}}', { path: item.path }))
  }
  if (data.largeDiffRenderLimit || data.tooLarge || data.tooLargeForConnection) {
    throw new Error(
      tr('{{path}} exceeds the comparison size limit. Open the file to inspect it.', {
        path: item.path
      })
    )
  }
  const binary =
    data.kind === 'binary' || data.originalIsBinary === true || data.modifiedIsBinary === true
  return {
    path: item.path,
    original: data.originalContent,
    modified: data.modifiedContent,
    binary,
    image:
      binary &&
      data.isImage &&
      typeof data.mimeType === 'string' &&
      data.mimeType.startsWith('image/')
        ? data.mimeType
        : undefined
  }
}
