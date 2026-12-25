import { tr } from '../../i18n/language'
import { isSupportedPersonalTuiAgent } from '../../../../src/shared/personal/phase1-surface-policy'
import { record } from '../../shell/records'
import type { Desktop } from '../../shell/desktop'
import { placeChat } from '../open'

export async function openParty(
  app: Desktop,
  address: string,
  agent?: string,
  messageIds?: string[]
) {
  const origin = app.workspace()
  const reply = await app.client.call('orchestration.partyLocation', {
    address,
    ...(messageIds?.length ? { messageIds } : {})
  })
  if (origin !== app.workspace()) {
    return
  }
  const target = record(reply) ? reply.location : undefined
  if (!record(target) || target.environmentId || target.peerFingerprint) {
    throw new Error(tr('This agent is no longer available on this computer.'))
  }
  for (const workspace of app.catalog.worktrees()) {
    if (workspace.isArchived) {
      continue
    }
    const layout = app.dock.layoutFor(workspace.id)
    if (!layout) {
      continue
    }
    for (const tab of layout.tabs) {
      const pane =
        target.kind === 'terminal' && typeof target.handle === 'string'
          ? tab.terminal?.panes.find((item) => item.terminalHandle === target.handle)
          : undefined
      const chat =
        target.kind === 'chat' &&
        target.worktreeId === workspace.id &&
        tab.kind === 'agent-session' &&
        tab.entityId === target.sessionId
      if (!pane && !chat) {
        continue
      }
      const group = layout.groups.find((item) => item.tabIds.includes(tab.id))
      if (group) {
        app.select(workspace.id)
        app.dock.focus(group.id, tab.id, workspace.id, pane?.leafId)
        return
      }
    }
  }
  if (
    target.kind === 'chat' &&
    typeof target.sessionId === 'string' &&
    typeof target.worktreeId === 'string' &&
    agent &&
    isSupportedPersonalTuiAgent(agent) &&
    app.catalog.worktrees().some((w) => w.id === target.worktreeId && !w.isArchived)
  ) {
    app.select(target.worktreeId)
    await placeChat(app, target.worktreeId, target.sessionId, agent)
    return
  }
  throw new Error(tr('The original tab or workspace is no longer open.'))
}
