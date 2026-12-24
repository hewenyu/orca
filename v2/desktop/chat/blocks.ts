import {
  pairToolBlocks,
  type NativeChatToolPair
} from '../../../src/shared/native-chat/tools/native-chat-tool-pairs'
import { buildEditCards } from '../../../src/shared/native-chat/tools/native-chat-edit-cards'
import type { NativeChatEditFile } from '../../../src/shared/native-chat/tools/native-chat-edit-model'
import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatSubagentEntry
} from '../../../src/shared/native-chat/native-chat-types'
import { buildNativeChatTaskListRows } from '../../../src/shared/native-chat/input/task-lists/native-chat-task-list-history'
import type { NativeChatTaskList } from '../../../src/shared/native-chat/input/task-lists/native-chat-task-list'
import {
  agentMessageDisplayText,
  agentMessageTranscriptText
} from '../../../src/shared/agent-session/view/messages/agent-message-display-text'

export type Part = {
  text?: string
  image?: { path?: string; alt?: string }
  tool?: NativeChatToolPair
  edits?: NativeChatEditFile[]
  tasks?: NativeChatTaskList
  agents?: NativeChatSubagentEntry[]
  background?: { label: string; state: string }
}
export function prose(row: NativeChatMessage) {
  return row.drawnMarkdown ?? agentMessageTranscriptText(row.blocks, row.from, row.shortened)
}
export function parts(row: NativeChatMessage) {
  const { blocks } = row
  const folded = row.drawnMarkdown ?? agentMessageDisplayText(blocks, row.from, row.shortened)
  const pairs = new Map<NativeChatBlock, NativeChatToolPair>()
  for (const pair of pairToolBlocks(blocks)) {
    const block = pair.call ?? pair.result
    if (block) {
      pairs.set(block, pair)
    }
  }
  const edits = buildEditCards(blocks).editCards
  const plans = buildNativeChatTaskListRows(blocks).rows
  const lines: Part[] = []
  if (folded) {
    lines.push({ text: folded })
  }
  for (const block of blocks) {
    if (block.type === 'text' && folded === undefined && block.text) {
      const previous = lines.at(-1)
      if (previous?.text) {
        previous.text = `${previous.text}\n\n${block.text}`
      } else {
        lines.push({ text: block.text })
      }
    }
    if (block.type === 'image-ref') {
      lines.push({ image: block })
    }
    if (block.type === 'background-task') {
      lines.push({ background: block })
    }
    if (block.type === 'subagent' || block.type === 'subagent-group') {
      lines.push({ agents: block.type === 'subagent' ? [block] : block.agents })
    }
    const tool = pairs.get(block)
    const plan = plans.get(block)
    if (plan) {
      lines.push({ tasks: plan.list })
    } else if (tool) {
      lines.push({ tool, edits: edits.get(block)?.files })
    }
  }
  return lines
}
