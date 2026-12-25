import { tr } from '../i18n/language'
import { agentSessionRewindFailureReason } from '../../../src/shared/agent-session/lifecycle/rewind/agent-session-rewind-request-types'
import { effect } from 'nsh'
import { isAdmissibleAgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-schemas'
import { readAgentSessionRefusalReference } from '../../../src/shared/agent-session/failures/agent-session-wire-refusals'
import { agentSessionRefusalFailure } from '../../../src/shared/agent-session/failures/agent-session-write-failure'
import { AGENT_SESSION_REWIND_RESET_TIMEOUT_MS } from '../../../src/shared/agent-session/lifecycle/rewind/agent-session-rewind-request'
import { isAgentSessionRewindResult } from '../../../src/shared/agent-session/lifecycle/rewind/agent-session-rewind'
import { nativeChatProseToMarkdown } from '../../../src/shared/native-chat/transcript/row-content/native-chat-prose'
import type {
  AgentJournalRenderItem,
  AgentJournalMessageItem
} from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import { record } from '../shell/records'
import type { Desktop } from '../shell/desktop'
import type { journal } from './journal'
import type { Attachment } from './attachments'
import { accepted } from './open'

export function trackRewind(app: Desktop, sessionId: string, stream: ReturnType<typeof journal>) {
  const { rewinds } = app.drafts
  const pending = () => rewinds()[sessionId]
  const reviewed = () => rewinds.update((all) => ({ ...all, [sessionId]: undefined }))
  effect(() => {
    const waiting = pending()
    if (!waiting || waiting.uncertain) {
      return
    }
    const { epoch, cursor, status } = stream.state()
    if (
      status === 'ready' &&
      epoch !== null &&
      (epoch !== waiting.epoch ||
        (waiting.sequence !== undefined && (cursor?.sequence ?? 0) >= waiting.sequence))
    ) {
      reviewed()
    }
  })
  effect(() => {
    const waiting = pending()
    if (!waiting || waiting.uncertain) {
      return
    }
    const timer = setTimeout(() => {
      if (pending() === waiting) {
        rewinds.update((all) => ({ ...all, [sessionId]: { ...waiting, uncertain: true } }))
      }
    }, AGENT_SESSION_REWIND_RESET_TIMEOUT_MS)
    return () => clearTimeout(timer)
  })
  return { pending, reviewed }
}

export async function fullMessage(app: Desktop, sessionId: string, item: AgentJournalRenderItem) {
  let source = item
  if (item.shortened) {
    const reply = await app.client.call('agentSession.item', { sessionId, itemId: item.itemId })
    if (
      !record(reply) ||
      !isAdmissibleAgentJournalRenderItem(reply.item) ||
      reply.item.itemId !== item.itemId ||
      reply.item.revision !== item.revision ||
      reply.item.shortened
    ) {
      throw new Error(tr('Cannot recover the full message. Load it before rewinding.'))
    }
    source = reply.item
  }
  if (
    source.body.kind !== 'message' ||
    source.body.role !== 'user' ||
    source.body.blocks.some(
      (block) => block.type !== 'text' && (block.type !== 'image-ref' || !block.path)
    )
  ) {
    throw new Error(tr('This message cannot be returned to the composer.'))
  }
  return source.body
}

function restoreDraft(app: Desktop, sessionId: string, body: AgentJournalMessageItem) {
  const { drafts } = app
  const text = nativeChatProseToMarkdown(body.blocks)
  const images: Attachment[] = body.blocks.flatMap((block) =>
    block.type === 'image-ref' && block.path
      ? [
          {
            path: block.path,
            previewUri: '',
            name: block.alt || block.path.split('/').pop() || 'Image',
            size: 0,
            image: true
          }
        ]
      : []
  )
  drafts.set(sessionId, [drafts.get(sessionId), text].filter(Boolean).join('\n\n'))
  if (body.skills?.length) {
    const skills = drafts.skills.get(sessionId) ?? []
    drafts.skills.set(sessionId, [
      ...skills,
      ...body.skills.filter((item) => !skills.some((old) => old.name === item.name))
    ])
  }
  if (images.length) {
    drafts.setFiles(sessionId, [...drafts.files(sessionId), ...images])
  }
}

export async function sendRewind(
  app: Desktop,
  sessionId: string,
  stream: ReturnType<typeof journal>,
  body: AgentJournalMessageItem,
  fields: { itemId: string; expectedEpoch: string; restoreFiles?: true }
) {
  const result = await stream.request('agentSession.rewind', fields, 180000).catch(() => null)
  if (record(result) && result.ok === false) {
    const refusal = readAgentSessionRefusalReference(result.refusal)
    if (
      refusal &&
      agentSessionRewindFailureReason(agentSessionRefusalFailure(refusal)) !== 'outcome-unknown'
    ) {
      accepted(result)
    }
  }
  const value =
    record(result) &&
    result.ok === true &&
    isAgentSessionRewindResult(result.value) &&
    result.value.itemId === fields.itemId
      ? result.value
      : undefined
  const waiting = { epoch: fields.expectedEpoch, sequence: value?.sequence, uncertain: !value }
  app.drafts.rewinds.update((all) => ({ ...all, [sessionId]: waiting }))
  restoreDraft(app, sessionId, body)
  if (value && (value.filesRollbackIncomplete || (fields.restoreFiles && !value.filesRestored))) {
    app.toast(tr('The chat was rewound. Check the workspace for unrestored files.'))
  }
}
