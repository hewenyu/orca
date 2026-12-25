import { cleanup, signal } from 'nsh'
import { agentSessionStatusSleptAt } from '../../../src/shared/agent-session/view/agent-session-status-slept-at'
import type { RuntimeRpcClient } from '../runtime'
import { record } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'

export function sleepingChats(client: RuntimeRpcClient) {
  const asleep = signal(new Set<string>())
  function update(ids: Set<string>, row: unknown) {
    if (!record(row) || typeof row.sessionId !== 'string') {
      return
    }
    const time = agentSessionStatusSleptAt({
      sleptAt: typeof row.sleptAt === 'number' ? row.sleptAt : undefined,
      hostExecutionOwned: row.hostExecutionOwned === true ? true : undefined
    })
    if (time !== null) {
      ids.add(row.sessionId)
    } else {
      ids.delete(row.sessionId)
    }
  }
  const reset = () => asleep.set(new Set())
  const stop = client.subscribe(
    'agentSession.subscribeStatus',
    {},
    (event) => {
      if (!record(event)) {
        return
      }
      if (event.type === 'snapshot' && Array.isArray(event.sessions)) {
        const ids = new Set<string>()
        for (const row of event.sessions) {
          update(ids, row)
        }
        asleep.set(ids)
      } else if (event.type === 'status') {
        const ids = new Set(asleep())
        update(ids, event.session)
        if (ids.size !== asleep().size) {
          asleep.set(ids)
        }
      } else if (event.type === 'removed' && Array.isArray(event.sessionIds)) {
        const ids = new Set(asleep())
        for (const id of event.sessionIds) {
          ids.delete(id)
        }
        if (ids.size !== asleep().size) {
          asleep.set(ids)
        }
      } else if (event.type === 'end') {
        reset()
      }
    },
    reset
  )
  cleanup(() => {
    void stop().catch(() => {})
  })
  return asleep
}

export function sleeping(app: Desktop, id: string) {
  if (!app.dock.ready() || id === app.catalog.activeId()) {
    return false
  }
  const layout = app.dock.layoutFor(id)
  for (const tab of layout?.tabs ?? []) {
    if (tab.kind === 'agent-session' && !app.asleepChats().has(tab.entityId)) {
      return false
    }
    if (
      tab.terminal?.panes.some(
        (p) =>
          !['sleeping', 'exited', 'failed', 'held'].includes(p.status ?? '') &&
          (p.terminalHandle || p.ptyId || p.status === 'starting' || p.status === 'resuming')
      )
    ) {
      return false
    }
  }
  for (const row of app.liveAgents().values()) {
    if (row.worktreeId === id && row.state !== 'done') {
      return false
    }
  }
  return true
}
