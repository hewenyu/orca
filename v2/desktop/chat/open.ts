import { tr } from '../i18n/language'
import type { AgentJournalSkillRef } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { Attachment } from './attachments'
import { chatMode } from '../settings/agents'
import { signal } from 'nsh'
import type { MenuItem } from 'nsh/desktop'
import {
  structuredAgentSessionCreateParams,
  type StructuredAgentSessionCreateParams,
  type StructuredAgentSessionForkSource,
  type StructuredAgentSessionFirstMessage
} from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { workerOperations } from './workers/operations'
import { replyDrafts } from './replies'
import type { Delivery } from './delivery'
import { createStructuredAgentSessionOperationId } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { readingPositions } from './reading-position'
import { agentNames, type Agent } from '../workspaces/agents'

export const providers: Agent[] = ['codex', 'claude', 'antigravity']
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
export function operationId() {
  return createStructuredAgentSessionOperationId(() => crypto.randomUUID())
}
export function accepted(result: unknown) {
  if (!record(result) || result.ok !== true) {
    const refusal = record(result) && record(result.refusal) ? result.refusal : result
    throw new Error(
      record(refusal)
        ? String(
            refusal.message ??
              refusal.reason ??
              refusal.code ??
              tr('The agent declined this operation.')
          )
        : tr('No agent response.')
    )
  }
  return result
}
export async function openChat(
  app: Desktop,
  agent: Agent,
  initial = '',
  group?: string,
  forkFrom?: StructuredAgentSessionForkSource,
  firstMessage?: StructuredAgentSessionFirstMessage
) {
  const id = app.catalog.activeId()
  if (!id) {
    throw new Error(tr('Choose a workspace to start a chat.'))
  }
  app.floating.set(false)
  const placement = group || app.dock.group()
  const forks = app.drafts.forks
  const key = JSON.stringify([id, agent, forkFrom, firstMessage?.body])
  const saved = forkFrom && forks.get(forkFrom.sessionId)
  const replay = saved?.key === key
  const params = replay
    ? saved.params
    : structuredAgentSessionCreateParams({
        sessionId: crypto.randomUUID(),
        agent,
        worktree: `id:${id}`,
        tabId: crypto.randomUUID(),
        randomUuid: () => crypto.randomUUID(),
        ...(firstMessage ? { firstMessage } : {}),
        ...(forkFrom ? { forkFrom } : { options: { permissionMode: chatMode(app, agent) } }),
        tabPlacement: placement ? { groupId: placement } : undefined
      })
  const { sessionId } = params.envelope
  if (forkFrom) {
    forks.set(forkFrom.sessionId, { key, params })
  }
  const reply = await app.client.call('agentSession.create', params, 90000)
  if (
    forkFrom &&
    !replay &&
    record(reply) &&
    reply.ok === false &&
    record(reply.refusal) &&
    reply.refusal.code !== 'agent_session_operation_unknown'
  ) {
    forks.delete(forkFrom.sessionId)
  }
  const result = accepted(reply)
  if (
    !record(result.value) ||
    typeof result.value.tabId !== 'string' ||
    result.value.sessionId !== sessionId
  ) {
    throw new Error(tr('No chat tab was created.'))
  }
  if (initial && !app.drafts.dirty(sessionId)) {
    app.drafts.set(sessionId, initial)
  }
  await placeChat(app, id, sessionId, agent, placement, result.value.tabId)
  if (
    params.firstMessage &&
    (!record(result.value.firstMessage) ||
      result.value.firstMessage.clientMessageId !== params.firstMessage.clientMessageId)
  ) {
    throw new Error(
      tr('The side chat opened. Check its timeline before sending the question again.')
    )
  }
  if (forkFrom) {
    forks.delete(forkFrom.sessionId)
  }
}
export async function placeChat(
  app: Desktop,
  workspace: string,
  sessionId: string,
  agent: Agent,
  groupId?: string,
  tabId?: string
) {
  const result = await app.dock.command(
    'openAgentSessionTab',
    { sessionId, agent, tabId, groupId: groupId || undefined },
    workspace
  )
  if (typeof result.tabId !== 'string') {
    throw new Error(tr('Could not confirm the chat tab.'))
  }
  if (app.workspace() !== workspace) {
    return
  }
  const actual = app.dock
    .layoutFor(workspace)
    ?.groups.find((g) => g.tabIds.includes(String(result.tabId)))
  const group = actual?.id || groupId
  if (group) {
    app.dock.focus(group, result.tabId, workspace)
  }
}
export function draftMenu(app: Desktop, text: string): MenuItem[] {
  const layout = app.dock.layout()
  const active = layout?.tabs.filter((tab) => tab.kind === 'agent-session') ?? []
  const result: MenuItem[] = active.map((tab) => ({
    label:
      tab.customTitle ||
      tab.generatedTitle ||
      `${tab.agentSessionAgent ?? 'Chat'} · ${tab.entityId.slice(0, 7)}`,
    onSelect: () => {
      const group = layout?.groups.find((g) => g.tabIds.includes(tab.id))
      if (!group) {
        return
      }
      app.drafts.set(
        tab.entityId,
        [app.drafts.get(tab.entityId), text].filter(Boolean).join('\n\n')
      )
      app.dock.focus(group.id, tab.id)
    }
  }))
  if (result.length) {
    result.push({ type: 'separator' })
  }
  for (const agent of providers) {
    result.push({
      label: tr('New {{agent}} chat', { agent: agentNames[agent] }),
      onSelect: () => app.run(openChat(app, agent, text))
    })
  }
  return result
}
