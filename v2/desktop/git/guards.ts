import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import type { Change } from './service'
import { status, type Status } from './status'
import { mutations } from '../explorer/mutations'
import { canDiscardStatusEntry } from '../../../src/shared/source-control/listing/source-control-entry-actions'

export function compareIndex(before: Status, after: Status, include: boolean) {
  const snapshot = (s: Status) =>
    JSON.stringify([
      s.head,
      s.branch,
      s.operation,
      s.identity,
      s.entries
        .filter((e) => include || e.area === 'staged')
        .map((e) => [e.path, e.oldPath, e.area, e.indexOid, e.status, e.conflictStatus])
    ])
  if (snapshot(before) !== snapshot(after)) {
    throw new Error('The index changed. Review the files and try again.')
  }
}

async function capture(app: Desktop, id: string, items: Change[]) {
  const revisions = new Map<string, string>()
  for (const { path, status } of items) {
    if (app.source.current() !== id) {
      throw new Error('The active workspace changed.')
    }
    if (status === 'deleted') {
      continue
    }
    const result = await app.client.call('shell.fileOperation', {
      worktree: `id:${id}`,
      expectedExecutionHostId: 'local',
      relativePath: path,
      action: { kind: 'inspect' }
    })
    if (!record(result) || typeof result.revision !== 'string') {
      throw new Error(`Could not verify ${path}.`)
    }
    revisions.set(path, result.revision)
  }
  return revisions
}

export async function reviewFiles(app: Desktop, id: string, items: Change[]) {
  const revisions = await capture(app, id, items)
  if (app.source.current() !== id) {
    throw new Error('The active workspace changed.')
  }
  return {
    revisions,
    async check() {
      const latest = await capture(app, id, items)
      for (const [path, revision] of revisions) {
        if (latest.get(path) !== revision) {
          throw new Error(`${path} changed. Review the latest version and try again.`)
        }
      }
    }
  }
}

export async function reviewDiscard(app: Desktop, items: Change[]) {
  const git = app.source
  const id = git.current()
  const original = git.state()
  const eligible = items.filter(canDiscardStatusEntry)
  if (!eligible.length || !original || !id || !git.ready()) {
    return
  }
  const title =
    eligible.length === 1
      ? `Discard changes to ${eligible[0].path}?`
      : `Discard changes in ${eligible.length} files?`
  const untracked = eligible.filter((e) => e.area === 'untracked')
  const tracked = eligible.filter((e) => e.area !== 'untracked')
  const op = mutations(app)
  const baseline = await reviewFiles(app, id, eligible)
  if (app.surface()) {
    return
  }
  app.open({
    kind: 'confirm',
    title,
    description:
      'Tracked files will revert to their staged versions. Untracked files will move to Trash. Uncommitted edits to tracked files will be lost.',
    action: 'Discard changes',
    run: () =>
      git.run(
        'Discard changes',
        async (call) => {
          compareIndex(original, status(await call('status')), true)
          await baseline.check()
          git.ensureSaved(eligible.map((e) => e.path))
          if (tracked.length) {
            const filePaths = tracked.map((e) => e.path)
            await (filePaths.length === 1
              ? call('discard', { filePath: filePaths[0] })
              : call('bulkDiscard', { filePaths }))
          }
          for (const entry of untracked) {
            await op.remove(entry.path, baseline.revisions.get(entry.path))
          }
        },
        id
      )
  })
}
