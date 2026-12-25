import { effect } from 'nsh'
import { tr } from '../i18n/language'
import type { RuntimeRpcClient } from '../runtime'
import { record, records } from '../shell/catalog'

export function watchFiles(
  client: RuntimeRpcClient,
  workspace: () => string,
  refresh: () => void,
  fail: (reason: unknown) => void
) {
  effect(() => {
    const id = workspace()
    if (!id) {
      return
    }
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = client.subscribe(
      'files.watch',
      { worktree: `id:${id}`, batchCadence: 'interval' },
      (event) => {
        if (!active || !record(event)) {
          return
        }
        if (event.type === 'error') {
          fail(new Error(String(event.message ?? tr('File watching stopped.'))))
          return
        }
        if (
          event.type === 'changed' &&
          records(event.events).some((change) => {
            const path = String(change.absolutePath ?? '')
            return !path.includes('/.git/') || /\/\.git\/(?:HEAD|index|refs\/.*)$/.test(path)
          }) &&
          !timer
        ) {
          timer = setTimeout(() => {
            timer = undefined
            if (active) {
              refresh()
            }
          }, 160)
        }
      },
      (error) => {
        if (active) {
          fail(error)
        }
      }
    )
    return () => {
      active = false
      clearTimeout(timer)
      void stop().catch(() => {})
    }
  })
}
