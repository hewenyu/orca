import { cleanup, signal } from 'nsh'
import { MAX_CONFIGURED_TERMINALS } from '../../shared/terminal/runtime-policy/terminal-limit-policy'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../shared/workspace/identity/floating-workspace-id'
import { tr } from '../i18n/language'
import { record, records, errorText } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'

type Data = Record<string, unknown>
type Session = Data & { handle: string; worktreeId: string; ptyId: string; incarnationId: string }
function valid(row: Data): row is Session {
  return (
    typeof row.handle === 'string' &&
    typeof row.worktreeId === 'string' &&
    typeof row.ptyId === 'string' &&
    !!row.ptyId &&
    typeof row.incarnationId === 'string' &&
    !!row.incarnationId
  )
}
export function sessions(app: Desktop) {
  const pending = signal(false)
  const limits = signal<Data>({})
  const daemon = signal<Data>({})
  const rows = signal<Session[]>([])
  const error = signal('')
  const controller = new AbortController()
  const request = (method: string, fields = {}) =>
    app.client.call(method, fields, 20000, controller.signal)
  async function list() {
    const result = await request('terminal.list', { includePreview: false })
    if (!record(result) || !Array.isArray(result.terminals)) {
      throw new Error(tr('Terminal list unavailable.'))
    }
    return records(result.terminals).filter(valid)
  }
  async function refresh() {
    if (pending()) {
      return
    }
    pending.set(true)
    try {
      const [items, status, limit] = await Promise.all([
        list(),
        request('terminalDaemon.severedStatus'),
        request('terminalDaemon.limit')
      ])
      if (!record(limit) || !record(status)) {
        throw new Error(tr('Terminal daemon unavailable.'))
      }
      rows.set(items)
      limits.set(limit)
      daemon.set(record(status.daemon) ? status.daemon : {})
      error.set('')
    } catch (cause) {
      if (!controller.signal.aborted) {
        error.set(errorText(cause))
      }
    } finally {
      pending.set(false)
    }
  }
  void refresh()
  const timer = setInterval(() => void refresh(), 12000)
  cleanup(() => {
    controller.abort()
    clearInterval(timer)
  })
  async function saveLimit(text: string) {
    const next = Number(text)
    if (!/^\d+$/.test(text) || next < 1 || next > MAX_CONFIGURED_TERMINALS) {
      throw new Error(`1 – ${MAX_CONFIGURED_TERMINALS}`)
    }
    const before = limits()
    const current = await request('terminalDaemon.limit')
    if (
      !record(current) ||
      current.daemonNonce !== before.daemonNonce ||
      current.maxTerminals !== before.maxTerminals ||
      current.editable !== true
    ) {
      await refresh()
      throw new Error(tr('Settings changed. Cancel and try again.'))
    }
    await request('terminalDaemon.setLimit', {
      maxTerminals: next,
      daemonNonce: before.daemonNonce
    })
    await refresh()
    if (limits().maxTerminals !== next) {
      throw new Error(tr('The terminal limit was not saved.'))
    }
  }
  const title = (row: Session) => String(row.title || row.worktreePath || row.worktreeId)
  function identity(row: Session) {
    const path =
      row.worktreeId === FLOATING_TERMINAL_WORKTREE_ID ? tr('Floating workspace') : row.worktreePath
    return [row.paneTitle !== row.title && row.paneTitle, path, `#${row.ptyId.slice(-8)}`]
      .filter(Boolean)
      .join(' · ')
  }
  function health() {
    const { verdict, detail } = daemon()
    if (verdict === 'live') {
      if (detail === 'it answered, but could not start a test terminal') {
        return tr('The terminal service could not start a test terminal.')
      }
      if (detail === "it answered, but refused this server's handshake") {
        return tr('The terminal service refused the connection.')
      }
      return tr('Connected')
    }
    if (verdict === 'exited') {
      return tr('The terminal service will restart with the next terminal.')
    }
    return verdict ? tr('Unverified') : ''
  }
  function stop(row: Session) {
    app.open({
      kind: 'confirm',
      title: tr('Stop session?'),
      description: `${title(row)}\n${identity(row)}\n${tr('This stops the running terminal and its processes.')}`,
      action: tr('Stop'),
      async run() {
        const match = (await list()).find(
          (t) =>
            t.ptyId === row.ptyId &&
            t.handle === row.handle &&
            t.incarnationId === row.incarnationId &&
            t.worktreeId === row.worktreeId
        )
        if (!match || match.executionHostId !== 'local') {
          throw new Error(tr('The terminal changed. Refresh and try again.'))
        }
        const result = await request('terminal.stopExact', {
          worktree: `id:${row.worktreeId}`,
          expectedPtyIds: [row.ptyId],
          expectedIncarnationId: row.incarnationId,
          targetOnly: true,
          keepHistory: true
        })
        await refresh()
        if (
          !record(result) ||
          result.postStopVerified === false ||
          result.stopped !== 1 ||
          !Array.isArray(result.stoppedPtyIds) ||
          !result.stoppedPtyIds.includes(row.ptyId)
        ) {
          throw new Error(tr('The terminal could not be stopped.'))
        }
      }
    })
  }
  function focus(row: Session) {
    const { worktreeId: id, tabId, leafId } = row
    if (typeof tabId !== 'string' || typeof leafId !== 'string') {
      return
    }
    const layout = app.dock.layoutFor(id)
    const group = layout?.groups.find((g) => g.tabIds.includes(tabId))
    const present = layout?.tabs
      .find((t) => t.id === tabId)
      ?.terminal?.panes.some((p) => p.leafId === leafId && p.ptyId === row.ptyId)
    if (!present || !group) {
      return app.toast(tr('The terminal changed. Refresh and try again.'), true)
    }
    if (id === FLOATING_TERMINAL_WORKTREE_ID) {
      app.show('workspaces')
      app.floating.set(true)
    } else {
      app.select(id)
    }
    app.dock.focus(group.id, tabId, id, leafId)
  }
  return { pending, limits, health, identity, error, rows, refresh, saveLimit, title, stop, focus }
}
