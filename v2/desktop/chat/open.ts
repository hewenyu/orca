import { signal } from 'nsh'
import type { MenuItem } from 'nsh/desktop'
import {
  structuredAgentSessionCreateFingerprint,
  createStructuredAgentSessionOperationId
} from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { agentNames, type Agent } from '../workspaces/agents'

export const providers: Agent[] = ['codex', 'claude', 'antigravity']
export function draftStore() {
  const drafts = signal<Record<string, string>>({})
  function set(id: string, text: string) {
    drafts.update((all) => ({ ...all, [id]: text }))
  }
  return { get: (id: string) => drafts()[id] ?? '', set }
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
export async function openChat(app: Desktop, agent: Agent, initial = '', group?: string) {
  const id = app.catalog.activeId()
  if (!id) {
    throw new Error('Choose a workspace to start a chat.')
  }
  app.floating.set(false)
  const placement = group || app.dock.group()
  const sessionId = crypto.randomUUID()
  const params = { agent, worktree: `id:${id}`, tabId: crypto.randomUUID() }
  const envelope = {
    sessionId,
    clientOperationId: operationId(),
    expectedRuntimeFence: null,
    payloadFingerprint: structuredAgentSessionCreateFingerprint({ sessionId, ...params })
  }
  const result = accepted(
    await app.client.call(
      'agentSession.create',
      {
        envelope,
        ...params,
        tabPlacement: placement ? { groupId: placement } : undefined
      },
      90000
    )
  )
  if (
    !record(result.value) ||
    typeof result.value.tabId !== 'string' ||
    result.value.sessionId !== sessionId
  ) {
    throw new Error('No chat tab was created.')
  }
  app.drafts.set(sessionId, initial)
  if (app.workspace() === id) {
    if (placement) {
      app.dock.focus(placement, result.value.tabId, id)
    }
    app.surface.set(null)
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
