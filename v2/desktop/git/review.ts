import { tr } from '../i18n/language'
import type { Comparison } from './comparison'
import { signal, untracked } from 'nsh'
import type { DiffAnnotation, DiffLine } from 'nsh/base'
export type ReviewNote = DiffAnnotation & { text: string; code: string; path: string }
export function reviews() {
  const entries = signal<Record<string, ReviewNote[]>>({})
  function list(tab: string) {
    return entries()[tab] ?? []
  }
  function clear(tab: string) {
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
    return Object.values(entries()).flatMap((rows) =>
      rows
        .filter((row) => row.text.trim())
        .map((row) =>
          tr(
            row.side === 'old' ? '{{path}} · line {{line}} (original)' : '{{path}} · line {{line}}',
            { path: row.path, line: row.line + 1 }
          )
        )
    )
  }
  function retain(live: Set<string>) {
    const ids = untracked(() => Object.keys(entries()))
    for (const id of ids) {
      if (!live.has(id)) {
        untracked(() => clear(id))
      }
    }
  }
  return { list, clear, add, edit, retain, pending }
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
