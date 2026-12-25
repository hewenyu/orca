import { cleanup, computed, effect, lifecycle, signal, untracked } from 'nsh'
import { structuredAgentSessionCreateParams } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-create'
import {
  structuredAgentSessionMessageSendMutation,
  structuredAgentSessionSendBody
} from '../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import { projectStructuredAgentSessionMessages } from '../../../src/shared/agent-session/view/structured-agent-session-message-projection'
import { projectNativeChatTranscript } from '../../../src/shared/native-chat/transcript/native-chat-transcript-projection'
import { runningStructuredAgentSessionTurnId } from '../../../src/shared/agent-session/view/structured-agent-session-live-turn'
import { decodeAgentSessionAgentsResult } from '../../../src/shared/agent-session/agent-discovery/agent-session-registered-agents'
import { isOrcaSessionId } from '../../../src/shared/agent-session/identity/orca-session-address'
import { record, records } from '../../desktop/shell/records'
import { readJournal } from '../../desktop/chat/read-journal'
import { delivery, type ConfirmDelivery } from '../../desktop/chat/delivery'
import { requests } from '../../desktop/chat/requests'
import { accepted, operationId } from '../../desktop/chat/receipt'
import { approvalKey, workerFeed, type Approval } from '../../desktop/chat/workers/feed'
import { answerWorker } from '../../desktop/chat/workers/answer'
import type { WorkerApprovalAnswerDecision } from '../../../src/shared/orchestration/approvals/worker-approval-payload'
import type { Context } from '../workspace/resource'
import { notice } from '../ui/controls'

export const agents = { codex: 'Codex', claude: 'Claude', antigravity: 'Antigravity' } as const
export type Agent = keyof typeof agents
export type Conversation = { sessionId: string; agent: Agent; title: string }
function supported(value: unknown): value is Agent {
  return typeof value === 'string' && Object.hasOwn(agents, value)
}
export async function chats(ctx: Context, cancel: AbortSignal) {
  const { client, worktree } = ctx
  const [snapshot, registered] = await Promise.all([
    client.call('session.tabs.list', { worktree }, 20000, cancel),
    client.call('agentSession.agents', {}, 20000, cancel)
  ])
  if (!record(snapshot) || !Array.isArray(snapshot.tabs)) {
    throw new Error('Could not read chats.')
  }
  const list = records(snapshot.tabs).flatMap((tab): Conversation[] => {
    const { type, agent, sessionId, title } = tab
    if (
      type !== 'agent-session' ||
      !supported(agent) ||
      typeof sessionId !== 'string' ||
      !isOrcaSessionId(sessionId)
    ) {
      return []
    }
    return [
      { sessionId, agent, title: typeof title === 'string' && title.trim() ? title : agents[agent] }
    ]
  })
  const available =
    decodeAgentSessionAgentsResult(registered)
      ?.map((row) => row.agent)
      .filter(supported) ?? []
  return { list, available }
}

export async function create(ctx: Context, agent: Agent): Promise<Conversation> {
  const randomUuid = () => crypto.randomUUID()
  const sessionId = randomUuid()
  const params = structuredAgentSessionCreateParams({
    sessionId,
    worktree: ctx.worktree,
    agent,
    randomUuid,
    options: { permissionMode: 'ask' }
  })
  const result = accepted(await ctx.client.call('agentSession.create', params, 90000))
  if (!record(result.value) || result.value.sessionId !== sessionId) {
    throw new Error('Could not verify the new conversation.')
  }
  return { agent, sessionId, title: agents[agent] }
}

export function conversation(ctx: Context, tab: Conversation) {
  const { client, session, phone, worktree } = ctx
  const { sessionId } = tab
  const { drafts } = session
  const error = signal('')
  const confirm = signal<ConfirmDelivery>()
  const title = () => agents[tab.agent]
  const shown = () => lifecycle() !== 'background' && phone.stack.routes().at(-1) === route
  const route = phone.stack.routes().at(-1)
  const listeners = new Set<() => void>()
  let live = true
  effect(() => {
    shown()
    untracked(() => {
      for (const listener of listeners) {
        listener()
      }
    })
  })
  cleanup(() => {
    live = false
    listeners.clear()
  })
  const stream = readJournal(client, sessionId, {
    shown,
    subscribeShown(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  })
  const { state } = stream
  const ready = () =>
    live &&
    shown() &&
    state().status === 'ready' &&
    state().fence !== null &&
    session.connection() === client
  const working = () => state().working ?? runningStructuredAgentSessionTurnId(state()) !== null
  const rows = computed(() => {
    const value = state()
    const messages = projectStructuredAgentSessionMessages(value.items, [], value.submissions)
    return projectNativeChatTranscript(messages, undefined, value).conversation
  })
  function run(job: Promise<unknown>) {
    error.set('')
    void job.catch((reason) => {
      if (live) {
        error.set(notice(reason))
      }
    })
  }
  const app = {
    client,
    drafts,
    workspace: () => worktree,
    run,
    open: (request: ConfirmDelivery) => confirm.set(request)
  }
  const prompts = requests({
    app,
    sessionId,
    workspace: worktree,
    ready,
    stream,
    rows: { has: (name) => !!session.info()?.capabilities.has(name) }
  })
  const receipt = delivery(app, sessionId, stream)
  const text = () => drafts.get(sessionId)
  const sending = () => drafts.sending().has(sessionId)
  const canSend = () =>
    ready() && !!text().trim() && !sending() && !receipt.uncertain() && !prompts.blocksSend()
  async function send() {
    if (!canSend()) {
      return
    }
    const message = text()
    const request = structuredAgentSessionMessageSendMutation({
      sessionId,
      clientOperationId: operationId(),
      expectedRuntimeFence: stream.fence(),
      body: structuredAgentSessionSendBody(message, []),
      delivery: 'queue-if-active'
    })
    await receipt.transmit({ request, message, images: [] })
  }
  const feed = workerFeed(client, sessionId)
  const prefix = `${sessionId}:ask:`
  const answerId = (entry: Approval) => prefix + approvalKey(entry)
  effect(() => {
    if (feed.current()) {
      const pending = new Set(feed.pending().map(answerId))
      untracked(() => drafts.workers.prune(prefix, pending))
    }
  })
  function answer(item: Approval, decision: WorkerApprovalAnswerDecision) {
    if (!ready()) {
      return
    }
    run(answerWorker(client, feed, drafts.workers, answerId, item, decision))
  }
  return {
    stream,
    rows,
    error,
    title,
    working,
    ready,
    confirm,
    run,
    prompts,
    receipt,
    text,
    sending,
    canSend,
    send,
    change: (value: string) => drafts.set(sessionId, value),
    bind: (key: string) => drafts.replies.bind(sessionId, key),
    feed,
    answer,
    blocked: (item: Approval) => drafts.workers.blocked(answerId(item))
  }
}
export type Chat = ReturnType<typeof conversation>
