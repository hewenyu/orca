import { tr } from '../i18n/language'
import type { StructuredAgentSessionCreateParams } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create'
import type { AgentJournalSkillRef } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { Attachment } from './delivery'
import { signal } from 'nsh'
import { workerOperations } from './workers/operations'
import { replyDrafts } from './replies'
import type { Delivery } from './delivery'
import { readingPositions } from './reading-position'
export function draftStore() {
  const read = readingPositions()
  const replies = replyDrafts()
  const rewinds = signal<
    Record<string, { epoch: string; sequence?: number; uncertain?: boolean } | undefined>
  >({})
  const forks = new Map<string, { key: string; params: StructuredAgentSessionCreateParams }>()
  const drafts = signal<Record<string, string>>({})
  function set(id: string, text: string) {
    drafts.update((all) => ({ ...all, [id]: text }))
  }
  const uploads = signal<Record<string, boolean>>({})
  const files = signal<Record<string, Attachment[]>>({})
  const setFiles = (id: string, next: Attachment[]) => {
    const previous = files()[id] ?? []
    files.update((all) => ({ ...all, [id]: next }))
    for (const item of previous) {
      if (item.previewUri.startsWith('blob:') && !next.includes(item)) {
        URL.revokeObjectURL(item.previewUri)
      }
    }
  }
  const skills = new Map<string, AgentJournalSkillRef[]>()
  const queueEdits = signal<
    Record<string, { id: string; expected: string; text: string } | undefined>
  >({})
  const pending = signal<Record<string, Delivery | undefined>>({})
  const sending = signal(new Set<string>())
  const mark = (id: string, active: boolean) =>
    sending.update((previous) => {
      const copy = new Set(previous)
      if (active) {
        copy.add(id)
      } else {
        copy.delete(id)
      }
      return copy
    })
  const busy = (id: string) => !!uploads()[id] || sending().has(id) || replies.writing().has(id)
  const dirty = (id: string) =>
    !!(
      replies.values().has(id) ||
      drafts()[id] ||
      files()[id]?.length ||
      pending()[id] ||
      queueEdits()[id]
    )
  const unsaved = () => {
    const ids = new Set([
      ...Object.keys(drafts()),
      ...Object.keys(files()),
      ...Object.keys(uploads()),
      ...Object.keys(queueEdits()),
      ...Object.keys(pending()),
      ...replies.values().keys(),
      ...replies.writing(),
      ...sending()
    ])
    return [...ids]
      .filter((id) => dirty(id) || busy(id))
      .map((id) => tr('Chat draft · {{id}}', { id: id.slice(0, 8) }))
  }
  function discard(id: string) {
    read.discard(id)
    set(id, '')
    setFiles(id, [])
    queueEdits.update((items) => ({ ...items, [id]: undefined }))
    pending.update((items) => ({ ...items, [id]: undefined }))
    skills.delete(id)
    forks.delete(id)
    rewinds.update((all) => ({ ...all, [id]: undefined }))
    replies.retain(id, new Set())
  }
  return {
    forks,
    read,
    working: new Map<string, () => boolean>(),
    workers: workerOperations(),
    replies,
    rewinds,
    dirty,
    busy,
    unsaved,
    discard,
    queueEdits,
    writing: () =>
      replies.writing().size > 0 || sending().size > 0 || Object.values(uploads()).some(Boolean),
    get: (id: string) => drafts()[id] ?? '',
    set,
    uploads,
    skills,
    files: (id: string) => files()[id] ?? [],
    setFiles,
    pending,
    sending,
    mark
  }
}
