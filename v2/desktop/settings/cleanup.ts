import { computed, effect, signal, cleanup } from 'nsh'
import {
  readHostWorkspaceCleanupRules,
  getDefaultWorkspaceCleanupRules,
  hasEnabledGeneralWorkspaceCleanupRule,
  type WorkspaceCleanupRules as Rules
} from '../../../src/shared/workspace-cleanup/workspace-cleanup-policy'
import type { Desktop } from '../shell/desktop'
import { record, records } from '../shell/records'
import { tr } from '../i18n/language'

type Preview = {
  rules: Rules
  rows: { id: string; branch: string; label: string; path: string; action: string; cause: string }[]
}
type Days = 'unchanged' | 'inactive'
export type Rule = 'merged' | Days | 'orchestrationWorkers'

export function workspaceCleanup(app: Desktop) {
  const report = signal<Record<string, unknown>>({})
  const read = computed(() =>
    readHostWorkspaceCleanupRules({
      workspaceCleanupPolicy: app.settings.value('workspaceCleanupPolicy')
    })
  )
  const rules = computed(() => {
    const source = read()
    return source.supported ? source.rules : getDefaultWorkspaceCleanupRules()
  })
  const enabled = computed(() => hasEnabledGeneralWorkspaceCleanupRule(rules()))
  const preview = signal<Preview>()
  const busy = signal(false)
  const disabled = () => !read().supported || busy() || report().running === true
  const nextRun = () =>
    typeof report().nextRunAt === 'number'
      ? new Date(Number(report().nextRunAt)).toLocaleString()
      : ''
  const changes = signal(new Set<string>())
  const controller = new AbortController()
  let version = 0
  async function refresh() {
    const id = ++version
    const reply = await app.client.call('workspaceCleanup.report')
    if (id === version && record(reply)) {
      report.set(reply)
    }
  }
  app.run(refresh())
  const timer = setInterval(() => app.run(refresh()), 30000)
  cleanup(() => {
    clearInterval(timer)
    controller.abort()
  })
  const signature = computed(() => JSON.stringify(rules()))
  effect(() => {
    signature()
    preview.set(undefined)
    changes.set(new Set<string>())
  })
  function apply(next: Rules, ids: string[] = [], branches: Record<string, string> = {}) {
    const before = rules()
    if (disabled()) {
      return
    }
    const deleting = ids.length > 0
    app.open({
      kind: 'confirm',
      title: tr(deleting ? 'Delete selected workspaces?' : 'Save cleanup rules?'),
      description: deleting
        ? tr('This deletes {{count}} workspaces. The host rechecks for unsaved changes.', {
            count: ids.length
          })
        : tr(
            'Automatic cleanup can permanently remove files. These rules will apply on the next scheduled run.'
          ),
      action: tr(deleting ? 'Delete' : 'Save'),
      danger: deleting,
      async run() {
        if (JSON.stringify(before) !== signature()) {
          throw new Error(tr('Settings changed. Cancel and try again.'))
        }
        busy.set(true)
        try {
          const result = await app.client.call(
            'workspaceCleanup.applyRules',
            {
              rules: next,
              expectedRules: before,
              worktreeIds: ids,
              expectedBranches: branches,
              timeoutMs: 120000
            },
            130000
          )
          if (!record(result) || result.status !== 'done') {
            throw new Error(tr('Settings changed. Cancel and try again.'))
          }
          preview.set(undefined)
          await refresh()
          if (deleting) {
            await app.catalog.refresh()
            app.toast(
              `${tr('Deleted')} ${String(result.deleted)} · ${tr('Kept')} ${String(result.kept)}`
            )
          }
          if (result.error) {
            throw new Error(String(result.error))
          }
        } finally {
          busy.set(false)
        }
      }
    })
  }
  function toggle(name: Rule, on: boolean) {
    const current = rules()
    apply({ ...current, [name]: { ...current[name], enabled: on } })
  }
  function days(name: Days, n: number) {
    const current = rules()
    apply({ ...current, [name]: { ...current[name], afterDays: n } })
  }
  function protect(on: boolean) {
    apply({ ...rules(), keepWhen: on ? 'any-local-files' : 'uncommitted' })
  }
  async function inspect() {
    if (disabled()) {
      return
    }
    const expected = rules()
    busy.set(true)
    try {
      const result = await app.client.call(
        'workspaceCleanup.preview',
        { rules: expected },
        120000,
        controller.signal
      )
      if (!record(result) || !Array.isArray(result.rows)) {
        throw new Error(tr('Cleanup preview is unavailable.'))
      }
      if (signature() !== JSON.stringify(expected) || controller.signal.aborted) {
        return
      }
      const rows = records(result.rows).flatMap((row) => {
        if (
          !record(row.evaluation) ||
          typeof row.worktreeId !== 'string' ||
          typeof row.repoName !== 'string' ||
          typeof row.displayName !== 'string' ||
          typeof row.branch !== 'string'
        ) {
          return []
        }
        return [
          {
            id: row.worktreeId,
            branch: row.branch,
            label: `${row.repoName} / ${row.displayName}`,
            path: String(row.path ?? ''),
            action: String(row.evaluation.action),
            cause: String(row.evaluation.cause ?? row.evaluation.reason ?? '')
          }
        ]
      })
      changes.set(new Set())
      preview.set({ rules: expected, rows })
    } finally {
      busy.set(false)
    }
  }
  function runNow() {
    app.open({
      kind: 'confirm',
      title: tr('Run cleanup rules?'),
      description: tr(
        'Sunshine will apply your configured cleanup rules to eligible workspaces. This can remove local worktrees and their files.'
      ),
      action: tr('Run cleanup'),
      async run() {
        await app.client.call('workspaceCleanup.runNow', { trigger: 'run-now' }, 180000)
        await app.catalog.refresh()
        await refresh()
        app.toast(tr('Cleanup run submitted.'))
      }
    })
  }
  function select(id: string, on: boolean) {
    changes.update((before) => {
      const next = new Set(before)
      if (on) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }
  function remove() {
    const view = preview()
    if (!view || JSON.stringify(view.rules) !== signature()) {
      return
    }
    const rows = view.rows.filter((r) => changes().has(r.id) && r.action === 'delete')
    if (rows.length) {
      apply(
        view.rules,
        rows.map((row) => row.id),
        Object.fromEntries(rows.map((row) => [row.id, row.branch]))
      )
    }
  }
  return {
    rules,
    disabled,
    enabled,
    busy,
    nextRun,
    toggle,
    days,
    protect,
    inspect,
    runNow,
    preview,
    changes,
    select,
    remove,
    history: () => records(report().runs).slice(0, 4)
  }
}
