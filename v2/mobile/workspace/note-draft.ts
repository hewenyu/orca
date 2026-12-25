import { computed, effect, untracked } from 'nsh'
import { workspaceKey, type NoteDraft } from '../buffers'
import { add, store, type Review, type Selection } from '../../desktop/git/file-review'
import type { Context } from './resource'

export function draftNote(
  ctx: Context,
  path: string,
  staged: boolean,
  current: () => Review | undefined
) {
  const workspace = workspaceKey(ctx.place)
  const key = JSON.stringify([workspace, path, staged])
  const { saved } = ctx.session
  const draft = computed(() => saved.notes().get(key))
  const changed = computed(() => !!draft() && draft()?.identity !== current()?.identity)
  const target = computed(() => (changed() ? undefined : draft()?.selection))
  const text = () => draft()?.text ?? ''
  const customLine = () => draft()?.customLine ?? ''
  const cancel = () => saved.note(key)
  function select(selection: Selection) {
    const identity = current()?.identity
    if (identity) {
      saved.note(key, {
        workspace,
        path,
        staged,
        selection,
        identity,
        text: text(),
        customLine: ''
      })
    }
  }
  function update(patch: Partial<Pick<NoteDraft, 'text' | 'customLine'>>) {
    const previous = draft()
    if (previous) {
      saved.note(key, { ...previous, ...patch, submitted: undefined })
    }
  }
  function reconcile(data: Review, pending: NoteDraft) {
    if (!pending.submitted || !data.comments.some((note) => note.id === pending.submitted)) {
      return false
    }
    if (draft() === pending) {
      cancel()
    }
    return true
  }
  effect(() => {
    const data = current()
    const pending = draft()
    if (data && pending?.submitted) {
      untracked(() => reconcile(data, pending))
    }
  })
  async function submit(value: Review, line: Selection) {
    const original = draft()
    if (!original || original.identity !== value.identity) {
      throw new Error('Select a line in the updated file.')
    }
    if (reconcile(value, original)) {
      return value
    }
    const id = original.submitted ?? crypto.randomUUID()
    const pending = { ...original, submitted: id }
    const comments = add(ctx, value, line, original.text, id)
    saved.note(key, pending)
    const result = await store(ctx, value, comments)
    if (!reconcile(result, pending)) {
      throw new Error('Could not verify the saved comment.')
    }
    return result
  }
  return { key, target, text, customLine, changed, select, update, cancel, submit }
}
