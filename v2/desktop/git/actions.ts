import { Clipboard } from 'nsh'
import type { MenuItem } from 'nsh/desktop'
import {
  canStageStatusEntry,
  canUnstageStatusEntry,
  canDiscardStatusEntry
} from '../../../src/shared/source-control/listing/source-control-entry-actions'
import { openFile } from '../panes/files'
import { reviewDiscard, reviewFiles } from './guards'
import { status } from './status'
import type { Desktop } from '../shell/desktop'
import { record } from '../shell/catalog'
import { diff, graph } from './tabs'
import type { Change } from './service'

export function commit(app: Desktop) {
  const git = app.source
  const id = git.current()
  const original = git.state()
  if (!original || !id || !git.ready()) {
    return
  }
  if (
    original.operation !== 'unknown' ||
    git.changes().some((e) => e.conflictStatus === 'unresolved')
  ) {
    app.toast('Resolve conflicts and finish the current Git operation first.', true)
    return
  }
  if (!git.message().trim()) {
    app.toast('Enter a commit message.')
    return
  }
  if (git.staged().length) {
    app.run(git.commit(false, id))
    return
  }
  const items = git.changes().filter(canStageStatusEntry)
  const count = items.length
  if (!count) {
    return
  }
  app.run(
    reviewFiles(app, id, items).then((baseline) => {
      if (app.surface()) {
        return
      }
      app.open({
        kind: 'confirm',
        title: 'Stage and commit?',
        description: `No files are staged. Stage and commit ${count} changed ${count === 1 ? 'file' : 'files'} in this workspace?`,
        action: 'Stage and commit',
        run: () => git.commit(true, id, original, baseline.check)
      })
    })
  )
}
export function gitMenu(app: Desktop): MenuItem[] {
  const git = app.source
  const noRemote = !git.state()?.upstream
  return [
    {
      label: 'Commit',
      disabled: !git.message().trim() || !git.changes().length,
      onSelect: () => commit(app)
    },
    { label: noRemote ? 'Publish Branch' : 'Push', onSelect: () => app.run(git.remote('push')) },
    { label: 'Pull', disabled: noRemote, onSelect: () => app.run(git.remote('pull')) },
    { label: 'Sync', disabled: noRemote, onSelect: () => app.run(git.remote('sync')) },
    { label: 'Fetch', onSelect: () => app.run(git.remote('fetch')) },
    { type: 'separator' },
    { label: 'Git Graph', onSelect: () => app.run(graph(app)) },
    { label: 'Refresh', onSelect: git.refresh }
  ]
}

export function discard(app: Desktop, items: Change[]) {
  app.run(reviewDiscard(app, items))
}

export function fileMenu(app: Desktop, item: Change): MenuItem[] {
  return [
    { label: 'Open changes', onSelect: () => app.run(diff(app, [item])) },
    {
      label: 'Open file',
      disabled: item.status === 'deleted',
      onSelect: () => app.run(openFile(app, item.path))
    },
    { label: 'Copy relative path', onSelect: () => app.run(Clipboard.writeText(item.path)) },
    { type: 'separator' },
    {
      label: 'Stage changes',
      disabled: !canStageStatusEntry(item),
      onSelect: () => app.run(app.source.update('stage', [item]))
    },
    {
      label: 'Unstage changes',
      disabled: !canUnstageStatusEntry(item),
      onSelect: () => app.run(app.source.update('unstage', [item]))
    },
    {
      label: 'Discard changes…',
      disabled: !canDiscardStatusEntry(item),
      onSelect: () => discard(app, [item])
    }
  ]
}

export function operation(app: Desktop, abort: boolean) {
  const git = app.source
  const id = git.current()
  const original = git.state()
  if (!original || original.operation === 'unknown') {
    return
  }
  const op = original.operation
  const run = () =>
    git.run(
      op,
      async (call) => {
        git.ensureSaved()
        const current = status(await call('status'))
        if (
          current.operation !== op ||
          current.identity !== original.identity ||
          current.head !== original.head ||
          (!abort && current.entries.some((e) => e.conflictStatus === 'unresolved'))
        ) {
          throw new Error('The operation changed. Refresh and try again.')
        }
        git.ensureSaved()
        const expectedRunIdentity = original.identity
        if (op === 'merge') {
          await (abort ? call('abortMerge', { expectedRunIdentity }) : call('completeMerge'))
        } else if (op === 'rebase') {
          if (abort) {
            await call('abortRebase', { expectedRunIdentity })
            return
          }
          const stop = await call('continueRebase', { action: 'inspect' })
          if (!record(stop) || !record(stop.stop)) {
            throw new Error('The rebase is no longer paused.')
          }
          const result = await call('continueRebase', { action: 'continue', expected: stop.stop })
          if (record(result) && result.outcome !== 'completed') {
            throw new Error(String(result.message ?? result.outcome))
          }
        } else if (op === 'revert' || op === 'cherry-pick') {
          await call(abort ? 'sequencerAbort' : 'sequencerContinue', {
            operation: op,
            expectedRunIdentity
          })
        }
      },
      id
    )
  if (abort) {
    app.open({
      kind: 'confirm',
      title: `Abort ${op}?`,
      description: 'The current conflict resolution will be discarded.',
      action: 'Abort',
      run
    })
  } else {
    app.run(run())
  }
}
