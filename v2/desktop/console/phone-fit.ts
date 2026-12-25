import { signal } from 'nsh'
import { tr } from '../i18n/language'
import { record } from '../shell/records'
import type { RuntimeRpcClient } from '../runtime'

type Hold = { terminal: string; driving: boolean; fitted: boolean }
export function phoneControl(client: RuntimeRpcClient) {
  const states = signal(new Map<number, Hold>())
  const pending = signal(false)
  const get = (handle: string) => [...states().values()].find((h) => h.terminal === handle)
  function clear(id: number) {
    states.update((previous) => {
      if (!previous.has(id)) {
        return previous
      }
      const next = new Map(previous)
      next.delete(id)
      return next
    })
  }
  function receive(id: number, terminal: string, event: Record<string, unknown>) {
    const before = states().get(id) ?? { terminal, driving: false, fitted: false }
    const next = { ...before }
    if (event.type === 'driver-changed' && record(event.driver)) {
      next.driving = event.driver.kind === 'mobile'
    } else if (event.type === 'fit-override-changed') {
      next.fitted = event.mode === 'mobile-fit'
    } else {
      return
    }
    if (!next.driving && !next.fitted) {
      clear(id)
    } else {
      states.update((prev) => new Map(prev).set(id, next))
    }
  }
  const matching = (row: Hold) => [
    ...new Set(
      [...states().values()].filter((h) => h.driving === row.driving).map((h) => h.terminal)
    )
  ]
  async function takeBack(row: Hold, all = false) {
    if (pending() || get(row.terminal) !== row) {
      return
    }
    pending.set(true)
    try {
      const handles = all ? matching(row) : [row.terminal]
      const outcomes = await Promise.allSettled(
        handles.map(async (terminal) => {
          if (get(terminal)?.driving !== row.driving) {
            return
          }
          const result = await client.call('terminal.restoreFit', { terminal })
          if (!record(result) || !result.restored) {
            throw new Error(tr('Could not restore the terminal size.'))
          }
        })
      )
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected') {
          throw outcome.reason
        }
      }
    } finally {
      pending.set(false)
    }
  }
  return { receive, clear, get, pending, matching, takeBack }
}
