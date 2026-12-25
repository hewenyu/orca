import { tr } from '../i18n/language'
import { openFile } from '../panes/files'
import { openPage } from '../inspector/external'
import type { Chat } from './session'

export async function visit(chat: Chat, value: string, literal = false) {
  if (!literal && /^https?:/iu.test(value)) {
    return openPage(value)
  }
  const { app } = chat
  const root = app.catalog.active()?.path.replace(/\/$/, '')
  if (!root || app.workspace() !== chat.workspace || value.length > 4096) {
    throw new Error(tr('Return to the original workspace to open this file.'))
  }
  const line = literal ? null : /(?:#L|:)(\d+)(?::(\d+)|-L\d+)?$/u.exec(value)
  const target = line ? value.slice(0, line.index) : value
  const decoded = literal ? target : decodeURIComponent(target.replace(/^file:\/\/(?=\/)/u, ''))
  const path = decoded.startsWith(`${root}/`)
    ? decoded.slice(root.length + 1)
    : decoded.replace(/^\.\//u, '')
  if (
    !path ||
    path.startsWith('/') ||
    /[:\\\p{Cc}]/u.test(path) ||
    path.split('/').some((item) => item === '..' || item === '.' || !item)
  ) {
    throw new Error(tr('Open a file inside this workspace or use an HTTP link.'))
  }
  await openFile(
    app,
    path,
    line ? Number(line[1]) : undefined,
    line?.[2] ? Number(line[2]) : undefined
  )
}
