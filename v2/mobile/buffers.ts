import { signal } from 'nsh'
import { draftStore } from '../desktop/chat/drafts'
import type { Place } from './transport/session'
import type { Selection } from '../desktop/git/file-review'

export type NoteDraft = {
  workspace: string
  path: string
  staged: boolean
  selection: Selection
  identity: string
  text: string
  customLine: string
  submitted?: string
}

export function workspaceKey({ tree }: Place) {
  return JSON.stringify([tree.repoId, tree.id, tree.instanceId, tree.path])
}

export function buffers() {
  const notes = signal(new Map<string, NoteDraft>())
  function note(key: string, value?: NoteDraft) {
    notes.update((all) => {
      const next = new Map(all)
      if (value) {
        next.set(key, value)
      } else {
        next.delete(key)
      }
      return next
    })
  }
  return { drafts: draftStore(), notes, note, commands: new Map<string, string>() }
}
export type Buffers = ReturnType<typeof buffers>
