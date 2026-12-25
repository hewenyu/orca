import { tr } from '../../i18n/language'
import { Clipboard, cleanup, computed, effect, signal } from 'nsh'
import { agentChildWorkViewOffersStop } from '../../../../src/shared/agent-status/child-work/agent-child-work-stop-targets'
import {
  structuredSessionBackgroundTasksView,
  structuredSessionListedTaskRun
} from '../../../../src/shared/agent-session/view/structured-session-background-tasks-view'
import { structuredSessionForegroundCommands } from '../../../../src/shared/agent-session/view/structured-session-foreground-commands'
import { runningStructuredAgentSessionTurnId } from '../../../../src/shared/agent-session/view/structured-agent-session-live-turn'
import {
  commandDetailTupleOf,
  type AgentSessionCommandDetailTuple
} from '../../../../src/shared/agent-session/background-tasks/agent-session-command-details'
import type { CommandDetailOpening } from '../../../../src/shared/agent-session/view/live-read/command-detail-authority'
import { record } from '../../shell/records'
import type { Chat } from '../session'

export type BackgroundRow = {
  id: string
  provider?: string
  kind: string
  name: string
  description?: string
  progress?: string
  state: string
  startedAt?: number
  tokens?: number
  stoppable: boolean
  command?: AgentSessionCommandDetailTuple
}

export function taskLabel(value: string) {
  return tr(value.slice(0, 1).toUpperCase() + value.slice(1))
}

export function background(chat: Chat) {
  const { state, stream, sessionId, app } = chat
  const view = computed(() => {
    const snapshot = state()
    return structuredSessionBackgroundTasksView(
      snapshot.backgroundTasks,
      runningStructuredAgentSessionTurnId(snapshot),
      structuredSessionForegroundCommands(snapshot.backgroundTasks, snapshot)
    )
  })
  const rows = computed<BackgroundRow[]>(() => {
    const { show, children, tasks, supportsStop } = view()
    if (!show) {
      return []
    }
    if (children) {
      return children
        .filter((row) => row.membership === 'live')
        .map((row) => ({
          id: JSON.stringify([row.id, row.invocation.invocationId, row.invocation.generation]),
          provider: row.providerId,
          name: row.name || row.description || taskLabel(row.kind),
          description: row.description,
          progress: row.lastMessage || row.operation?.toolName,
          kind: row.kind,
          state: row.state,
          startedAt: row.firstObservedAt,
          tokens: row.totalTokens,
          stoppable: supportsStop && agentChildWorkViewOffersStop(row),
          command: row.kind === 'command' ? commandDetailTupleOf(row) : undefined
        }))
    }
    return tasks.map((row) => ({
      id: row.id,
      provider: row.id,
      kind: row.kind,
      name: row.name || row.description || taskLabel(row.kind),
      description: row.description,
      state: row.state ?? 'working',
      startedAt: row.startedAt,
      tokens: row.totalTokens,
      stoppable: supportsStop && row.stoppable !== false
    }))
  })
  const stopping = signal('')
  const selected = signal('')
  const active = computed(() => rows().find((row) => row.id === selected()))
  const exact = signal('')
  let read: CommandDetailOpening | null = null
  function clear() {
    read?.close()
    read = null
    exact.set('')
    selected.set('')
  }
  cleanup(clear)
  effect(() => {
    if (!chat.workers.feed.expanded() || !active() || !chat.ready()) {
      clear()
    }
  })
  function valid() {
    return chat.ready() && chat.workers.feed.active() && chat.workspace === app.workspace()
  }
  async function show(row: BackgroundRow) {
    clear()
    if (!valid()) {
      return
    }
    selected.set(row.id)
    if (!row.command || !active()) {
      return
    }
    stream.fence()
    const opening = stream.commands.open(
      row.command,
      () => valid() && selected() === row.id && !!active()
    )
    if (!opening) {
      return
    }
    read = opening
    opening.onLost(() => exact.set(''))
    const { childWorkId, invocationId, generation } = row.command
    const reply = await app.client
      .call(
        'agentSession.backgroundCommand',
        {
          sessionId,
          childWorkId,
          invocation: { invocationId, generation }
        },
        10000
      )
      .catch(() => null)
    if (
      read === opening &&
      opening.check() &&
      opening.fence === state().fence &&
      record(reply) &&
      typeof reply.command === 'string'
    ) {
      exact.set(reply.command)
    }
  }
  async function copy() {
    stream.fence()
    if (!exact() || !read?.check() || read.fence !== state().fence) {
      exact.set('')
      throw new Error(tr('This command is no longer available.'))
    }
    await Clipboard.writeText(exact())
  }
  const listing = () => JSON.stringify(rows().map((row) => [row.id, row.provider, row.stoppable]))
  function stop(row?: BackgroundRow) {
    const target = row?.provider
    const run = target && structuredSessionListedTaskRun(view(), target)
    const stamp = listing()
    const { fence, epoch } = state()
    if (
      !valid() ||
      stopping() ||
      (row ? !row.stoppable || !target || !run : !view().offersStopAll)
    ) {
      return
    }
    app.open({
      kind: 'confirm',
      title: row ? tr('Stop background task?') : tr('Stop all background tasks?'),
      description: row
        ? row.name
        : tr('Stop subagents and commands for this conversation. The agent may need to restart.'),
      action: tr('Stop'),
      async run() {
        if (stopping()) {
          return
        }
        const changed = () =>
          target
            ? !rows().some(
                (item) => item.id === row?.id && item.provider === target && item.stoppable
              ) || structuredSessionListedTaskRun(view(), target) !== run
            : listing() !== stamp || !view().offersStopAll
        if (!valid() || stream.fence() !== fence || state().epoch !== epoch || changed()) {
          throw new Error(tr('Background work changed. Review the current list.'))
        }
        stopping.set(row?.id || '*')
        try {
          const { value } = await stream.write('agentSession.cancel', {
            turnId: 'background-tasks',
            scope: 'background-tasks',
            ...(target ? { taskId: target } : {})
          })
          if (!record(value) || !value.cancelled || value.turnId !== 'background-tasks') {
            throw new Error(tr('The host did not confirm the stop. Review the current task.'))
          }
        } finally {
          stopping.set('')
        }
      }
    })
  }
  return { rows, view, stopping, active, clear, show, copy, exact, stop }
}
export type Background = ReturnType<typeof background>
