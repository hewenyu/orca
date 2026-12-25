import {
  nativeChatWorkRunEntries,
  nativeChatWorkRunMember,
  nativeChatWorkRunSpans
} from '../../../src/shared/native-chat/transcript/folding/native-chat-work-run'
import { splitNativeChatBlocks } from '../../../src/shared/native-chat/tools/native-chat-tool-fold'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { companionDiffCallId } from '../../../src/shared/native-chat/tools/native-chat-companion-diff'
import { buildEditCards } from '../../../src/shared/native-chat/tools/native-chat-edit-cards'
import type { NativeChatEditFile } from '../../../src/shared/native-chat/tools/native-chat-edit-model'
import {
  pairToolBlocks,
  type NativeChatToolPair
} from '../../../src/shared/native-chat/tools/native-chat-tool-pairs'
import { buildNativeChatTaskListRows } from '../../../src/shared/native-chat/input/task-lists/native-chat-task-list-history'

type Step =
  | { kind: 'thought'; message: NativeChatMessage }
  | { kind: 'tool'; pair: NativeChatToolPair; files?: NativeChatEditFile[] }
export type Group = {
  id: string
  start: number
  messages: NativeChatMessage[]
  activity: boolean
  lead?: NativeChatMessage
}

function member(message: NativeChatMessage, working: boolean) {
  if (message.from || message.unsent || message.deliveryState) {
    return null
  }
  const candidate = message.role === 'tool' ? { ...message, role: 'assistant' as const } : message
  const part = nativeChatWorkRunMember(candidate, false, working)
  if (!part || part === 'thought') {
    return part
  }
  if (buildNativeChatTaskListRows(message.blocks).rows.size) {
    return null
  }
  return message.drawnMarkdown ? 'lead' : part
}

export function conversationGroups(
  messages: readonly NativeChatMessage[],
  turns: ReadonlyMap<string, string | undefined>,
  finding: boolean,
  working: boolean
) {
  const groups: Group[] = []
  const members = messages.map((message) => (finding ? null : member(message, working)))
  const runs = nativeChatWorkRunSpans(
    members.map((member, index) => ({
      member,
      draws: true,
      scope: turns.get(messages[index].id)
    }))
  )
  const lengths = new Map(runs.map((run) => [run[0], run.length]))
  for (let start = 0; start < messages.length;) {
    const message = messages[start]
    const size = lengths.get(start) ?? 1
    const part = members[start]
    const activity =
      size > 1 ||
      ((part === 'lead' || part === 'tool') &&
        message.blocks.filter((block) => block.type === 'tool-call').length > 1)
    const lead =
      activity && part === 'lead'
        ? { ...message, blocks: splitNativeChatBlocks(message.blocks).prose }
        : undefined
    groups.push({
      id: message.id,
      start,
      activity,
      messages: messages.slice(start, start + size),
      lead
    })
    start += size
  }
  return groups
}

export function activityDetails(messages: NativeChatMessage[], fileKey: (path: string) => string) {
  const { blocks } = nativeChatWorkRunEntries(messages)
  const pairs = pairToolBlocks(blocks)
  const edits = buildEditCards(blocks).editCards
  const landed = new Map<string, Set<string>>()
  for (const [call, edit] of edits) {
    if (call.type === 'tool-call' && call.callId) {
      landed.set(
        call.callId,
        new Set(
          edit.files
            .filter((file) => file.added + file.removed > 0)
            .map((file) => fileKey(file.path))
        )
      )
    }
  }
  const rows = new Map(pairs.map((pair) => [pair.call ?? pair.result, pair]))
  const steps = messages.flatMap<Step>((message) => {
    if (message.role === 'reasoning') {
      return [{ kind: 'thought' as const, message }]
    }
    return message.blocks.flatMap((block) => {
      if (block.type !== 'tool-call' && block.type !== 'tool-result') {
        return []
      }
      const pair = rows.get(block)
      if (!pair) {
        return []
      }
      const owner = pair.call && companionDiffCallId(pair.call)
      const files = pair.call && edits.get(pair.call)?.files
      const unique =
        owner && files ? files.filter((file) => !landed.get(owner)?.has(fileKey(file.path))) : files
      if (files?.length && !unique?.length && !pair.result?.isError) {
        return []
      }
      return [{ kind: 'tool' as const, pair, files: unique }]
    })
  })
  return { blocks, steps }
}
