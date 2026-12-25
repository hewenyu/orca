import { tr } from '../i18n/language'
import type { Comparison } from './comparison'
import { signal, untracked } from 'nsh'
import type { DiffAnnotation, DiffLine } from 'nsh/base'
export type ReviewNote = DiffAnnotation & { text: string; code: string; path: string }
type MergeDraft = { revision: string; path: string; text: string; initial: string }
export function reviews() {
  const applying = signal(new Set<string>())
  async function apply(tab: string, action: () => Promise<void>) {
    if (applying().has(tab)) {
      throw new Error(tr('A merge is already being applied.'))
    }
    applying.update((ids) => new Set(ids).add(tab))
    try {
      await action()
    } finally {
      applying.update((ids) => {
        const next = new Set(ids)
        next.delete(tab)
        return next
      })
    }
  }
  const results = signal(new Map<string, MergeDraft>())
  function result(id: string) {
    return results().get(id)
  }
  function setResult(id: string, value?: MergeDraft) {
    results.update((before) => {
      const next = new Map(before)
      if (value) {
        next.set(id, value)
      } else {
        next.delete(id)
      }
      return next
    })
  }
  function dirty(id: string) {
    const draft = result(id)
    return (
      applying().has(id) ||
      (!!draft && draft.text !== draft.initial) ||
      list(id).some((note) => note.text.trim())
    )
  }
  const entries = signal<Record<string, ReviewNote[]>>({})
  function list(tab: string) {
    return entries()[tab] ?? []
  }
  function clear(tab: string) {
    if (result(tab)) {
      setResult(tab)
    }
    const next = { ...entries() }
    delete next[tab]
    entries.set(next)
  }
  function add(tab: string, path: string, line: DiffLine, code: string) {
    const id = crypto.randomUUID()
    entries.update((all) => ({
      ...all,
      [tab]: [...list(tab), { ...line, id, path, code, text: '' }]
    }))
    return id
  }
  function edit(tab: string, id: string, text?: string) {
    entries.update((all) => ({
      ...all,
      [tab]: list(tab).flatMap((note) =>
        note.id !== id ? [note] : text === undefined ? [] : [{ ...note, text }]
      )
    }))
  }
  function pending() {
    const notes = Object.values(entries()).flatMap((rows) =>
      rows
        .filter((row) => row.text.trim())
        .map((row) =>
          tr(
            row.side === 'old' ? '{{path}} · line {{line}} (original)' : '{{path}} · line {{line}}',
            { path: row.path, line: row.line + 1 }
          )
        )
    )
    return [
      ...notes,
      ...[...results().values()]
        .filter((draft) => draft.text !== draft.initial)
        .map((draft) => tr('Merge result · {{path}}', { path: draft.path }))
    ]
  }
  function retain(live: Set<string>) {
    const ids = untracked(() => new Set([...Object.keys(entries()), ...results().keys()]))
    for (const id of ids) {
      if (!live.has(id)) {
        untracked(() => clear(id))
      }
    }
  }
  return { list, clear, add, edit, retain, pending, dirty, result, setResult, apply, applying }
}

export function notePrompt(notes: ReviewNote[]) {
  return notes
    .filter((note) => note.text.trim())
    .map((note) =>
      [`${note.path}:${note.line + 1} (${note.side})`, `> ${note.code}`, note.text.trim()].join(
        '\n'
      )
    )
    .join('\n\n')
}

export function groupNotes(notes: ReviewNote[], data: Comparison | undefined) {
  const active: ReviewNote[] = []
  const outdated: ReviewNote[] = []
  if (data && notes.length) {
    const lines = { old: data.original.split(/\r?\n/), new: data.modified.split(/\r?\n/) }
    for (const note of notes) {
      const current =
        !data.binary && note.path === data.path && lines[note.side][note.line] === note.code
      if (current) {
        active.push(note)
      } else {
        outdated.push(note)
      }
    }
  }
  return { active, outdated }
}
