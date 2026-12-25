import { computed, effect, signal } from 'nsh'
import {
  nativeChatTurnOpenedPullRequests,
  type NativeChatOpenedPullRequest,
  type NativeChatOpenedPullRequestsCache
} from '../../../src/shared/native-chat/tools/native-chat-opened-pull-requests'
import type { SessionProps } from './session'
import { toolOutput } from './tool-output'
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
  { app, sessionId }: SessionProps,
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
  const orderedRows = computed(() => {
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
    return {
      messages: ordered.map((row) => row.message),
      keys: ordered.map((row) => row.turnKey),
      partialTurnKey,
      last
    }
  })
  const outputs = signal(new Map<string, string | null>())
  const evidence = computed<{
    fullOutputs: ReadonlyMap<string, string | null>
    cache: NativeChatOpenedPullRequestsCache
  }>(() => ({
    fullOutputs: outputs(),
    cache: new WeakMap()
  }))
  const requests = computed(() => {
    if (!app.prefs.device.flag('chatPullRequests')) {
      return
    }
    const { messages, keys, partialTurnKey, last } = orderedRows()
    const result = nativeChatTurnOpenedPullRequests(messages, keys, {
      partialTurnKey,
      ...evidence()
    })
    const byTail = new Map<string, readonly NativeChatOpenedPullRequest[]>()
    for (const [turn, opened] of result.byTurn) {
      const tail = last.get(turn)
      if (tail) {
        byTail.set(tail, opened)
      }
    }
    return { byTail, clipped: result.clippedCreateOutputs, revision: result.latestChangeKey }
  })
  const missing = computed(() => requests()?.clipped.find((id) => !outputs().has(id)))
  effect(() => {
    const id = missing()
    if (!id) {
      return
    }
    const ctrl = new AbortController()
    void toolOutput(app.client, sessionId, id, ctrl.signal)
      .then(
        (output) => (output.partial ? null : output.text),
        () => null
      )
      .then((result) => {
        if (!ctrl.signal.aborted) {
          outputs.update((all) => new Map(all).set(id, result))
        }
      })
    return () => ctrl.abort()
  })
  const changes = computed(() => {
    const { messages, keys, partialTurnKey, last } = orderedRows()
    const diffs = nativeChatTurnDiffs(messages, keys, undefined, partialTurnKey, fileKey)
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
  return { agents, changes, requests, drawer, selected, messages, fileKey }
}
