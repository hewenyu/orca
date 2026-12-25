import type { Desktop } from '../shell/desktop'
import { openFile } from '../panes/files'
type Location = { path: string; line?: number; column?: number }
type History = { rows: Location[]; cursor: number }
export function locations() {
  const history = new Map<string, History>()
  function visit(id: string, item: Location) {
    const list = history.get(id)
    const rows = list ? list.rows.slice(0, list.cursor + 1) : []
    const last = rows.at(-1)
    if (last?.path === item.path && last.line === item.line) {
      rows.pop()
    }
    rows.push(item)
    const visible = rows.slice(-100)
    history.set(id, { rows: visible, cursor: visible.length - 1 })
  }
  async function move(app: Desktop, delta: number) {
    const id = app.workspace()
    const list = history.get(id)
    if (!list) {
      return
    }
    const target = list.cursor + delta
    const item = list.rows[target]
    if (!item) {
      return
    }
    await openFile(app, item.path, item.line, item.column, false, true)
    if (app.workspace() === id && history.get(id) === list) {
      list.cursor = target
    }
  }
  return { visit, move }
}
