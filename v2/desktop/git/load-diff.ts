import { signal, effect } from 'nsh'
import type { DiffLineRange } from 'nsh/base'
import type { Desktop } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { paths, combined, readDiff, type DiffSpec, type Comparison } from './comparison'

export function loadDiff(app: Desktop, spec: DiffSpec, path: string) {
  const git = app.source
  const files = paths(spec, path)
  const multi = spec.diffSource?.startsWith('combined-')
  const value = signal<Comparison>()
  const patch = signal('')
  const skipped = signal<string[]>([])
  const busy = signal(true)
  const selected = signal<DiffLineRange | null>()
  const error = signal('')
  effect(() => {
    const id = app.workspace()
    if (!spec.commitCompare && !spec.branchCompare) {
      app.filesVersion()
    }
    const controller = new AbortController()
    const stop = controller.signal
    const get = async () => {
      if (multi) {
        const result = await combined(git, id, spec, files, stop)
        if (stop.aborted) {
          return
        }
        patch.set(result.patch)
        skipped.set(result.skipped)
      } else {
        const next = await readDiff(git, id, spec, files[0], stop)
        if (stop.aborted) {
          return
        }
        selected.set(null)
        value.set(next)
      }
      error.set('')
    }
    void get()
      .catch((e) => {
        if (!stop.aborted) {
          error.set(errorText(e))
        }
      })
      .finally(() => {
        if (!stop.aborted) {
          busy.set(false)
        }
      })
    return () => controller.abort()
  })
  return { files, multi, value, patch, skipped, busy, error, selected }
}
