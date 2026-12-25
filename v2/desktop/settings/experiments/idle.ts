import { cleanup, effect, type Accessor } from 'nsh'
import { record } from '../../shell/records'
import type { hostSettings } from '../host'
import type { createDock } from '../../panes/layout'
import type { RuntimeRpcClient } from '../../runtime'
import type { Workspace } from '../../shell/catalog'

type Settings = ReturnType<typeof hostSettings>
export function experiments(settings: Settings) {
  const input = settings.value('desktopExperiments')
  const data = record(input) ? input : {}
  return {
    sharedCodex: data.sharedCodex === true,
    agentHibernation: data.agentHibernation === true,
    idleMinutes: typeof data.idleMinutes === 'number' ? data.idleMinutes : 30
  }
}

// The NSH window knows which tabs are visible. Only the daemon knows whether a PTY is
// safe to stop. Wait a full interval after leaving a tab or observing a new binding.
export function watchIdleAgents(
  client: RuntimeRpcClient,
  settings: Settings,
  sessions: Accessor<Record<string, unknown>[]>,
  worktrees: Accessor<Workspace[]>,
  workspace: Accessor<string>,
  dock: ReturnType<typeof createDock>,
  fail: (error: unknown) => void
) {
  const seen = new Map<string, { id: string; since: number; next: number }>()
  let pending = false
  function background() {
    const result = new Map<string, { ptyId: string; worktreeId: string; generation: number }>()
    for (const tree of worktrees()) {
      if (tree.isArchived) {
        continue
      }
      const layout = dock.layoutFor(tree.id)
      if (!layout) {
        continue
      }
      const visible = new Set(
        tree.id === workspace() ? layout.groups.map((group) => dock.selected(group.id)) : []
      )
      for (const tab of layout.tabs) {
        if (!tab.terminal || visible.has(tab.id)) {
          continue
        }
        for (const pane of tab.terminal.panes) {
          if (!pane.status && pane.ptyId && pane.terminalHandle) {
            result.set(`${tab.id}:${pane.leafId}`, {
              ptyId: pane.ptyId,
              worktreeId: tree.id,
              generation: pane.ptyGeneration ?? 0
            })
          }
        }
      }
    }
    return result
  }
  function scan(allowSleep: boolean) {
    const prefs = experiments(settings)
    if (!prefs.agentHibernation || !dock.ready()) {
      seen.clear()
      return
    }
    const panes = background()
    const now = Date.now()
    const left = new Set(seen.keys())
    for (const row of sessions()) {
      const key = row.paneKey
      if (
        typeof key !== 'string' ||
        row.state !== 'done' ||
        typeof row.receivedAt !== 'number' ||
        !record(row.providerSession) ||
        typeof row.providerSession.id !== 'string'
      ) {
        continue
      }
      const pane = panes.get(key)
      if (!pane || pane.worktreeId !== row.worktreeId) {
        continue
      }
      const id = JSON.stringify([
        pane.ptyId,
        pane.generation,
        row.agentType,
        row.providerSession.id,
        row.stateStartedAt
      ])
      left.delete(key)
      const before = seen.get(key)
      if (!before || before.id !== id || now < before.since) {
        seen.set(key, { id, since: now, next: now })
        continue
      }
      if (
        !allowSleep ||
        pending ||
        now < before.next ||
        now - before.since < prefs.idleMinutes * 60000
      ) {
        continue
      }
      before.next = now + 60000
      pending = true
      void client
        .call(
          'agentStatus.hibernate',
          {
            paneKey: key,
            ptyId: pane.ptyId,
            worktreeId: pane.worktreeId,
            sessionId: row.providerSession.id,
            receivedAt: row.receivedAt
          },
          30000
        )
        .catch(fail)
        .finally(() => {
          pending = false
        })
    }
    for (const key of left) {
      seen.delete(key)
    }
  }
  effect(() => scan(false))
  const tick = setInterval(() => scan(true), 10000)
  cleanup(() => clearInterval(tick))
}
