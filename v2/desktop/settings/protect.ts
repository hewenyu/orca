import { effect, cleanup } from 'nsh'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/records'

export function pendingWorkspaces(app: Desktop) {
  const workspaces = new Set<string>()
  for (const id of app.documents.dirty()) {
    const doc = app.documents.find(id)
    if (doc) {
      workspaces.add(doc.source.workspace)
    }
  }
  for (const tree of app.catalog.worktrees()) {
    if (
      app.dock
        .layoutFor(tree.id)
        ?.tabs.some(
          (t) =>
            (t.kind === 'agent-session' &&
              (app.drafts.dirty(t.entityId) || app.drafts.busy(t.entityId))) ||
            (t.kind === 'diff' && app.reviews.list(t.id).some((note) => note.text.trim()))
        )
    ) {
      workspaces.add(tree.id)
    }
  }
  return workspaces
}

export function reportUnsaved(app: Desktop) {
  const reporterId = crypto.randomUUID()
  let previous = ''
  let dead = false
  let send = Promise.resolve()
  let retry: ReturnType<typeof setTimeout> | undefined
  cleanup(() => {
    dead = true
    clearTimeout(retry)
  })
  function publish(worktreeIds: string[], key: string, attempt = 0) {
    send = send.then(async () => {
      if (dead || key !== previous) {
        return
      }
      try {
        const result = await app.client.call(
          'workspaceCleanup.reportUnsavedEditors',
          {
            worktreeIds,
            reporterId
          },
          5000
        )
        if (!record(result) || !result.recorded) {
          throw new Error('Could not report unsaved work to workspace cleanup.')
        }
      } catch (error) {
        if (dead || key !== previous) {
          return
        }
        if (attempt === 0) {
          app.fail(error)
        }
        retry = setTimeout(
          () => publish(worktreeIds, key, attempt + 1),
          Math.min(30000, 1000 * 2 ** attempt)
        )
      }
    })
  }
  effect(() => {
    const workspaces = pendingWorkspaces(app)
    const worktreeIds = [...workspaces].sort()
    const key = JSON.stringify(worktreeIds)
    if (previous === key) {
      return
    }
    previous = key
    clearTimeout(retry)
    publish(worktreeIds, key)
  })
}
