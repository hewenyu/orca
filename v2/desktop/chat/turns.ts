import { computed, signal } from 'nsh'
import {
  nativeChatTurnDiffs,
  type NativeChatTurnDiff
} from '../../../src/shared/native-chat/tools/native-chat-turn-diffs'
import { compareNativeChatTranscriptMessages } from '../../../src/shared/native-chat/transcript/native-chat-transcript-projection'
import type { NativeChatSubagentEntry } from '../../../src/shared/native-chat/native-chat-types'
import type { timeline } from './timeline'
import type { journal } from './journal'

export function turnDetails(
  rows: ReturnType<typeof timeline>,
  stream: ReturnType<typeof journal>,
  root?: string
) {
  const agents = computed(() => {
    const result = new Map<string, NativeChatSubagentEntry>()
    for (const [id, record] of stream.state().subagentRoster ?? []) {
      result.set(id, record.entry)
    }
    for (const [id] of rows.contents().subagentRows) {
      if (!result.has(id)) {
        result.set(id, { id, label: id, state: 'unverifiable' })
      }
    }
    return result
  })
  const prefix = root && `${root.replace(/\/$/u, '')}/`
  const fileKey = (value: string) =>
    prefix && value.startsWith(prefix) ? value.slice(prefix.length) : value.replace(/^\.\//u, '')
  const changes = computed(() => {
    const { conversation, byId, partialTurnKey, subagentRows } = rows.contents()
    const last = new Map<string, string>()
    const ordered = conversation.map((message) => {
      const turnKey = byId.get(message.id)
      if (turnKey) {
        last.set(turnKey, message.id)
      }
      return { message, turnKey }
    })
    if (subagentRows.size) {
      for (const entries of subagentRows.values()) {
        for (const entry of entries) {
          ordered.push(entry)
        }
      }
      ordered.sort((left, right) =>
        compareNativeChatTranscriptMessages(left.message, right.message)
      )
    }
    const diffs = nativeChatTurnDiffs(
      ordered.map((row) => row.message),
      ordered.map((row) => row.turnKey),
      undefined,
      partialTurnKey,
      fileKey
    )
    const summaries = new Map<string, NativeChatTurnDiff>()
    for (const [turn, diff] of diffs) {
      const tail = last.get(turn)
      if (tail && diff.files.length) {
        summaries.set(tail, diff)
      }
    }
    return summaries
  })
  const drawer = signal<string>()
  const selected = computed(() => agents().get(drawer() ?? ''))
  const messages = computed(
    () =>
      rows
        .contents()
        .subagentRows.get(drawer() ?? '')
        ?.map((row) => row.message) ?? []
  )
  return { agents, changes, drawer, selected, messages }
}
