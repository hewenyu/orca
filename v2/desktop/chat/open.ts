import { tr } from '../i18n/language'
import { chatMode } from '../settings/agents'
import type { MenuItem } from 'nsh/desktop'
import {
  structuredAgentSessionCreateParams,
  type StructuredAgentSessionForkSource,
  type StructuredAgentSessionFirstMessage
} from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { accepted } from './receipt'
export { accepted, operationId } from './receipt'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { agentNames, type Agent } from '../workspaces/agents'

export const providers: Agent[] = ['codex', 'claude', 'antigravity']
export { draftStore } from './drafts'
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
