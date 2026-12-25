import { tr } from '../i18n/language'
import { Picker } from 'nsh'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES,
  sanitizeAgentSessionAttachmentName,
  isCommittedAgentSessionAttachmentPath
} from '../../../src/shared/agent-session/agent-session-attachments'
import { formatNativeChatFileReference } from '../../../src/shared/native-chat/input/composer/agent-image-paste'
import { record } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'

export type Attachment = {
  path: string
  previewUri: string
  name: string
  size: number
  image: boolean
}
export function fileReference(path: string) {
  if (!path || /[\p{Cc}]/u.test(path)) {
    throw new Error(tr('Cannot reference a file with control characters.'))
  }
  return formatNativeChatFileReference(path)
}
export function messageWithFiles(message: string, files: Attachment[]) {
  const paths = files.filter((file) => !file.image).map((file) => fileReference(file.path))
  return [message, ...paths].filter(Boolean).join('\n')
}
function encode(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 4096) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 4096))
  }
  return btoa(binary)
}
export async function upload(app: Desktop, sessionId: string, file: File) {
  const { client } = app
  const name = sanitizeAgentSessionAttachmentName(file.name)
  const start = await client.call('agentSessionAttachment.uploadStart', {
    sessionId,
    name,
    byteLength: file.size
  })
  if (!record(start) || typeof start.uploadId !== 'string') {
    throw new Error(tr('The host did not accept the attachment.'))
  }
  const { uploadId } = start
  try {
    for (
      let offset = 0;
      offset < Math.max(1, file.size);
      offset += AGENT_SESSION_ATTACHMENT_CHUNK_BYTES
    ) {
      const bytes = await file.slice(offset, offset + AGENT_SESSION_ATTACHMENT_CHUNK_BYTES).bytes()
      await client.call('agentSessionAttachment.uploadAppend', {
        uploadId,
        offset,
        contentBase64: encode(bytes)
      })
    }
    const result = await client.call('agentSessionAttachment.uploadCommit', { uploadId })
    if (
      !record(result) ||
      typeof result.path !== 'string' ||
      !isCommittedAgentSessionAttachmentPath(result.path) ||
      result.byteLength !== file.size
    ) {
      throw new Error(tr('The host did not confirm this file.'))
    }
    return result.path
  } catch (error) {
    await client.call('agentSessionAttachment.uploadAbort', { uploadId }).catch(() => {})
    throw error
  }
}
export function attachments(app: Desktop, sessionId: string, acceptImages: () => boolean) {
  const { drafts } = app
  const files = () => drafts.files(sessionId)
  const uploading = () => !!drafts.uploads()[sessionId]
  const mark = (active: boolean) =>
    drafts.uploads.update((old) => ({ ...old, [sessionId]: active }))
  function add(item: Attachment) {
    drafts.setFiles(sessionId, [...files(), item])
  }
  async function attach(picks: File[]) {
    if (!picks.length) {
      return
    }
    if (uploading() || drafts.sending().has(sessionId)) {
      throw new Error(tr('Wait for the previous upload to finish.'))
    }
    mark(true)
    try {
      for (const file of picks) {
        if (file.size > AGENT_SESSION_ATTACHMENT_MAX_BYTES) {
          throw new Error(tr('{{name}} exceeds 50 MB.', { name: file.name }))
        }
        const image = acceptImages() && /^image\/(jpeg|png|webp|gif)$/i.test(file.type)
        if (image) {
          const images = files().filter((row) => row.image)
          if (
            images.length >= AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT ||
            file.size + images.reduce((sum, row) => sum + row.size, 0) >
              AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES
          ) {
            throw new Error(tr('Keep images under 64 MB and 20 files per message.'))
          }
        }
        const path = await upload(app, sessionId, file)
        add({
          path,
          name: file.name,
          size: file.size,
          image,
          previewUri: image ? URL.createObjectURL(file) : ''
        })
      }
    } finally {
      mark(false)
    }
  }
  function reference(uris: string[]) {
    for (const uri of uris) {
      const url = new URL(uri)
      if (url.protocol !== 'file:' || url.host || !url.pathname.startsWith('/')) {
        throw new Error(tr('Choose a local file.'))
      }
      const path = decodeURIComponent(url.pathname)
      fileReference(path)
      if (files().every((row) => row.path !== path)) {
        add({ name: path.split('/').pop() || path, path, size: 0, image: false, previewUri: '' })
      }
    }
  }
  async function pick(images = false) {
    const items = images
      ? await Picker.pickImages({ multiple: true, limit: 20 })
      : await Picker.pickFiles({
          multiple: true,
          limit: 20,
          maxSize: AGENT_SESSION_ATTACHMENT_MAX_BYTES
        })
    await attach(
      items.map((item) => {
        if (!item.file) {
          throw new Error(tr('Choose files under 50 MB each.'))
        }
        return item.file
      })
    )
  }
  function remove(file: Attachment) {
    drafts.setFiles(
      sessionId,
      files().filter((row) => row !== file)
    )
  }
  return { files, remove, attach, reference, pick, uploading }
}
