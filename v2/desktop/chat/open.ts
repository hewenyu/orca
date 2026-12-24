import type { AgentJournalSkillRef } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { Attachment } from './attachments'
import { signal } from 'nsh'
import type { MenuItem } from 'nsh/desktop'
import {
  structuredAgentSessionCreateParams,
  type StructuredAgentSessionForkSource
} from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create'
import type { Delivery } from './delivery'
import { createStructuredAgentSessionOperationId } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { agentNames, type Agent } from '../workspaces/agents'

export const providers: Agent[] = ['codex', 'claude', 'antigravity']
export function draftStore() {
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
  const busy = (id: string) => !!uploads()[id] || sending().has(id)
  const dirty = (id: string) =>
    !!(drafts()[id] || files()[id]?.length || pending()[id] || queueEdits()[id])
  const unsaved = () => {
    const ids = new Set([
      ...Object.keys(drafts()),
      ...Object.keys(files()),
      ...Object.keys(uploads()),
      ...Object.keys(queueEdits()),
      ...Object.keys(pending()),
      ...sending()
    ])
    return [...ids]
      .filter((id) => dirty(id) || busy(id))
      .map((id) => `Chat draft · ${id.slice(0, 8)}`)
  }
  function discard(id: string) {
    set(id, '')
    setFiles(id, [])
    queueEdits.update((items) => ({ ...items, [id]: undefined }))
    pending.update((items) => ({ ...items, [id]: undefined }))
    skills.delete(id)
  }
  return {
    dirty,
    busy,
    unsaved,
    discard,
    queueEdits,
    writing: () => sending().size > 0 || Object.values(uploads()).some(Boolean),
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
              'The agent declined this operation.'
          )
        : 'No agent response.'
    )
  }
  return result
}
export async function openChat(
  app: Desktop,
  agent: Agent,
  initial = '',
  group?: string,
  forkFrom?: StructuredAgentSessionForkSource
) {
  const id = app.catalog.activeId()
  if (!id) {
    throw new Error('Choose a workspace to start a chat.')
  }
  app.floating.set(false)
  const placement = group || app.dock.group()
  const sessionId = crypto.randomUUID()
  const params = structuredAgentSessionCreateParams({
    sessionId,
    agent,
    worktree: `id:${id}`,
    tabId: crypto.randomUUID(),
    randomUuid: () => crypto.randomUUID(),
    ...(forkFrom ? { forkFrom } : { options: { permissionMode: 'ask' } }),
    tabPlacement: placement ? { groupId: placement } : undefined
  })
  const result = accepted(await app.client.call('agentSession.create', params, 90000))
  if (
    !record(result.value) ||
    typeof result.value.tabId !== 'string' ||
    result.value.sessionId !== sessionId
  ) {
    throw new Error('No chat tab was created.')
  }
  app.drafts.set(sessionId, initial)
  await placeChat(app, id, sessionId, agent, placement, result.value.tabId)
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
    throw new Error('Could not confirm the chat tab.')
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
      label: `New ${agentNames[agent]} chat`,
      onSelect: () => app.run(openChat(app, agent, text))
    })
  }
  return result
}
