import { signal } from 'nsh'
import type { AskAnswerSelection } from '../../../src/shared/native-chat/input/questions/native-chat-ask-answer'

export type ReplyDraft = {
  index?: number
  picks?: AskAnswerSelection[]
  feedback?: string
}

export type ReplyBinding = {
  initial?: ReplyDraft
  change: (draft: ReplyDraft) => void
}

export function replyDrafts() {
  const values = signal(new Map<string, Map<string, ReplyDraft>>())
  const writing = signal(new Set<string>())
  function mark(id: string, active: boolean) {
    writing.update((previous) => {
      const next = new Set(previous)
      if (active) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }
  function retain(id: string, keys: Set<string>) {
    const before = values().get(id)
    if (!before || [...before.keys()].every((key) => keys.has(key))) {
      return
    }
    const next = new Map(values())
    const remaining = new Map([...before].filter(([key]) => keys.has(key)))
    if (remaining.size) {
      next.set(id, remaining)
    } else {
      next.delete(id)
    }
    values.set(next)
  }
  function bind(id: string, key: string): ReplyBinding {
    return {
      initial: values().get(id)?.get(key),
      change(draft) {
        const entries = new Map(values().get(id))
        entries.set(key, draft)
        values.set(new Map(values()).set(id, entries))
      }
    }
  }
  return { mark, writing, values, bind, retain }
}
