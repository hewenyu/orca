import { cleanup, signal } from 'nsh'
import type { RuntimeRpcClient } from '../../desktop/runtime'
import type { Screen, Scope } from '../navigation'

export type Context = Screen & Scope & { client: RuntimeRpcClient; worktree: string }
export function resource<T>(request: (cancel: AbortSignal) => Promise<T>) {
  const result = signal<T>()
  const pending = signal(false)
  const error = signal('')
  let current: AbortController | undefined
  let disposed = false
  async function refresh() {
    if (disposed) {
      return
    }
    current?.abort()
    const controller = new AbortController()
    current = controller
    pending.set(true)
    error.set('')
    try {
      const data = await request(controller.signal)
      if (!controller.signal.aborted) {
        result.set(data)
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        error.set(e instanceof Error ? e.message : 'Could not load data.')
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.set(false)
      }
    }
  }
  cleanup(() => {
    disposed = true
    current?.abort()
  })
  void refresh()
  return { result, pending, error, refresh }
}
