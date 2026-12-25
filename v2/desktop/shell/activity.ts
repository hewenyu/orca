import { parsePaneKey } from '../../../src/shared/workspace-layout/stable-pane-id'
import { chatPaneKey } from '../../../src/shared/agent-session/view/chat-pane-address'
import { latestLiveAgentStatusRowsByPaneKey } from '../../../src/shared/agent-status/live-agent-status-rows'
import { z } from 'zod'
import { cleanup, computed, signal } from 'nsh'
import type { RuntimeRpcClient } from '../runtime'
import type { createDock } from '../panes/layout'
import { record, records } from './records'
const agentState = z.object({
  paneKey: z.string(),
  receivedAt: z.number(),
  state: z.enum(['blocked', 'waiting', 'working', 'done']),
  restoredUnconfirmed: z.boolean().optional(),
  providerSessionOnly: z.boolean().optional(),
  tabId: z.string().optional(),
  worktreeId: z.string().optional(),
  agentType: z.string().optional(),
  paneSleep: z.unknown().optional(),
  prompt: z.string().optional(),
  title: z.string().optional()
})

export type ActivityTarget = { worktreeId?: unknown; paneKey?: unknown; tabId?: unknown }
export function focusTarget(
  dock: ReturnType<typeof createDock>,
  treeId: string,
  event: ActivityTarget
) {
  const layout = dock.layoutFor(treeId)
  const key = typeof event.paneKey === 'string' ? parsePaneKey(event.paneKey) : undefined
  const tab =
    layout?.tabs.find((t) =>
      t.kind === 'agent-session' ? chatPaneKey(t.entityId) === event.paneKey : t.id === key?.tabId
    ) ?? layout?.tabs.find((t) => t.id === event.tabId)
  if (!tab) {
    return
  }
  const group = layout?.groups.find((g) => g.tabIds.includes(tab.id))
  const pane =
    key?.tabId === tab.id ? tab.terminal?.panes.find((p) => p.leafId === key.leafId) : undefined
  if (group) {
    dock.focus(group.id, tab.id, treeId, pane?.leafId)
  }
}

export function activityFeed(client: RuntimeRpcClient, fail: (e: unknown) => void) {
  const sessions = signal<Record<string, unknown>[]>([])
  const notifications = signal<Record<string, unknown>[]>([])
  const readAt = signal(0)
  const subscribed = signal(false)
  const stop = client.subscribe(
    'agentStatus.subscribe',
    {},
    (event) => {
      if (record(event) && Array.isArray(event.rows)) {
        sessions.set(records(event.rows))
        subscribed.set(true)
      }
    },
    fail
  )
  const liveAgents = computed(() =>
    latestLiveAgentStatusRowsByPaneKey(
      sessions().flatMap((row) => agentState.safeParse(row).data ?? [])
    )
  )
  const attention = computed(() =>
    [...liveAgents().values()].filter((row) => row.state === 'waiting' || row.state === 'blocked')
  )
  const activity = computed(() => {
    const live = [
      ...attention(),
      ...[...liveAgents().values()].filter(
        (row) => row.state === 'done' && Number(row.receivedAt) > readAt()
      )
    ]
    const hidden = new Set<unknown>()
    const rows: Record<string, unknown>[] = [...live]
    for (const event of notifications()) {
      if (event.type === 'dismiss') {
        hidden.add(event.notificationId)
      } else if (
        event.type === 'notification' &&
        !hidden.has(event.notificationId) &&
        Number(event.emittedAt ?? Infinity) > readAt() &&
        !live.some((row) => row.paneKey && row.paneKey === event.paneKey)
      ) {
        if (event.notificationId) {
          hidden.add(event.notificationId)
        }
        rows.push(event)
      }
    }
    return rows
  })
  cleanup(() => {
    void stop().catch(() => {})
  })
  return { sessions, notifications, readAt, subscribed, liveAgents, attention, activity }
}
