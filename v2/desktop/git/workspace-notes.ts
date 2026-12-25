import { computed, type Accessor } from 'nsh'
import type { DiffComment } from '../../../src/shared/file-review/diff-comment-types'
import type { Desktop } from '../shell/desktop'
import { tr } from '../i18n/language'
import {
  add,
  loadDiff,
  metadata,
  notes,
  remove,
  reviewFor,
  reviewItems,
  store
} from './file-review'
import type { Comparison } from './compare-files'
import type { ReviewNote } from './review'

const changed = 'This comment has changed. Review it before deleting.'
const unavailable = 'The file changed. Review it again.'

export function workspaceNotes(
  app: Desktop,
  tab: string,
  file: { path: string; staged: boolean; oldPath?: string } | undefined,
  data: Accessor<Comparison | undefined>
) {
  const location = computed(() => {
    const tree = app.catalog.active()
    const view = data()
    if (!tree || !file || view?.path !== file.path || app.source.current() !== tree.id) {
      return
    }
    const ctx = { client: app.client, worktree: `id:${tree.id}`, place: { tree } }
    const info = metadata(ctx, { worktree: tree })
    const entries = app.source.changes().filter((entry) => entry.path === file.path)
    const item = reviewItems(tree.id, entries, info).find(
      (entry) =>
        entry.scope === (file.staged ? 'staged' : 'unstaged') && entry.oldPath === file.oldPath
    )
    if (!item) {
      return
    }
    return { ctx, review: reviewFor(item, view, info) }
  })
  const saved = computed(() => {
    const current = location()
    return current ? notes(current.review) : []
  })
  const groups = computed(() => {
    const view = data()
    const count = view?.modified ? view.modified.split(/\r?\n/).length : 0
    const inline = []
    const other = []
    for (const row of saved()) {
      if (!row.stale && !view?.binary && row.note.lineNumber > 0 && row.note.lineNumber <= count) {
        inline.push({
          id: `saved:${row.note.id}`,
          line: row.note.lineNumber - 1,
          side: 'new' as const
        })
      } else {
        other.push(row)
      }
    }
    return { inline, other }
  })
  async function save(note: ReviewNote) {
    const current = location()
    if (!current || !file || note.side !== 'new' || note.path !== file.path) {
      throw new Error(tr(unavailable))
    }
    const { ctx, review } = current
    const latest = await loadDiff(ctx, file.path, file.staged, new AbortController().signal)
    const line = note.line + 1
    if (
      latest.identity !== review.identity ||
      latest.data.modified.split(/\r?\n/)[note.line] !== note.code
    ) {
      app.source.refresh()
      throw new Error(tr(unavailable))
    }
    const comments = add(ctx, latest, { line, start: line }, note.text, note.id)
    const result = latest.comments.some((n) => n.id === note.id)
      ? latest
      : await store(ctx, latest, comments)
    const written = result.comments.find((row) => row.id === note.id)
    if (
      written?.body !== note.text.trim() ||
      written.filePath !== note.path ||
      written.lineNumber !== line
    ) {
      throw new Error(tr('Could not verify the saved comment.'))
    }
    await app.catalog.refresh()
    if (app.reviews.list(tab).includes(note)) {
      app.reviews.edit(tab, note.id)
    }
  }

  function confirm(note: DiffComment) {
    const current = location()
    if (!current) {
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Remove comment'),
      description: note.body,
      action: tr('Remove comment'),
      async run() {
        const result = await remove(current.ctx, current.review, note)
        await app.catalog.refresh()
        if (result.comments.some((n) => n.id === note.id)) {
          throw new Error(tr(changed))
        }
      }
    })
  }

  return { saved, groups, confirm, save, available: () => !!location() }
}
export type WorkspaceNotes = ReturnType<typeof workspaceNotes>
