import { tr } from '../i18n/language'
import { trackRewind } from './rewind'
import { runningStructuredAgentSessionTurnId } from '../../shared/agent-session/view/structured-agent-session-live-turn'
import { controller } from './workers/controller'
import { requests } from './requests'
import { turnDetails } from './turns'
import { timeline } from './timeline'
import { historyActions } from './branches'
import { parseNativeChatSideChatDraft } from '../../shared/native-chat/input/commands/native-chat-side-chat-command'
import { agentSessionLatestFailureLine } from '../../shared/agent-session/failures/agent-session-visible-failures'
import {
  agentSessionConversationCommandFields,
  isAgentSessionConversationCommandResult,
  AGENT_SESSION_CONVERSATION_COMMAND_TIMEOUT_MS
} from '../../shared/agent-session/conversation-context/agent-session-conversation-command'
import type { AgentJournalSkillRef } from '../../shared/agent-session/journal/agent-session-journal-types'
import { attachments, messageWithFiles } from './attachments'
import { cleanup, computed, effect, signal } from 'nsh'
import { structuredAgentSessionMessageSendMutation } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { checkedMessage, checkInstructions, oversizedDraft } from './messageLimits'
import type { ShellProps } from '../shell/desktop'
import { agentNames, launchLocalTerminal, localCommand, type Agent } from '../workspaces/agents'
import { operationId } from './open'
import { delivery } from './delivery'
import { journal } from './journal'
import { selection } from './selection'

export type SessionProps = ShellProps & { sessionId: string; agent: Agent; group: string }
export function createChat({ app, sessionId, agent, group }: SessionProps) {
  const { drafts, client } = app
  const name = agentNames[agent]
  const workspace = app.workspace()
  const stream = journal(client, sessionId)
  const { state } = stream
  const menu = selection(client, sessionId, agent, stream)
  const text = () => drafts.get(sessionId)
  const update = (value: string) => drafts.set(sessionId, value)
  const uploads = attachments(app, sessionId, () => menu.options()?.acceptsImages === true)
  const { files } = uploads
  const sending = () => drafts.sending().has(sessionId)
  const reset = trackRewind(app, sessionId, stream)
  const ready = () => !reset.pending() && state().status === 'ready' && state().fence !== null
  const working = computed(
    () => state().working ?? runningStructuredAgentSessionTurnId(state()) !== null
  )
  const guard = () => !ready() || working()
  drafts.working.set(sessionId, guard)
  cleanup(() => {
    if (drafts.working.get(sessionId) === guard) {
      drafts.working.delete(sessionId)
    }
  })
  const props = { app, sessionId, agent, group }
  const rows = timeline(props, stream, menu, working)
  const workers = controller(props, ready)
  const prompts = requests({ ...props, workspace, ready, stream, rows })
  const turns = turnDetails(rows, stream, props, app.catalog.active()?.path)
  const history = historyActions(props, stream, rows, working)
  const receipt = delivery(app, sessionId, stream)
  const overLimit = computed(() => oversizedDraft(text()))
  const canSend = () =>
    ready() &&
    !overLimit() &&
    !stream.stopping() &&
    !prompts.blocksSend() &&
    !uploads.uploading() &&
    !sending() &&
    !receipt.uncertain() &&
    !menu.pending() &&
    !!(text().trim() || files().length)
  let alive = true
  let last = ''
  const dismissed = signal(false)
  cleanup(() => {
    alive = false
  })
  effect(() => {
    const { status, fence, latestTurn } = state()
    const version = [status, fence, latestTurn?.itemId, latestTurn?.turn.state].join('/')
    if (status === 'ready' && last !== version) {
      const first = !last
      last = version
      app.run(menu.refresh())
      if (first) {
        app.run(menu.inspect())
      }
    }
  })
  const failure = computed(() => agentSessionLatestFailureLine(state().items).line)
  const checkedThrough = signal(-1)
  const setup = computed(() => {
    if (dismissed()) {
      return
    }
    if (menu.cli() === 'missing') {
      return 'cliMissing'
    }
    const recent = failure()
    if (recent && recent.sequence > checkedThrough()) {
      return recent.fact.kind
    }
    return menu.catalog()?.unavailable?.reason
  })
  const needsAccess = () =>
    setup() === 'cliMissing' || setup() === 'agentCommandNotRunnable' || setup() === 'notSignedIn'
  async function recheck() {
    const latest = failure()?.sequence
    await menu.inspect(true)
    const catalog = menu.catalog()
    if (latest !== undefined && catalog && catalog.origin !== 'unknown' && !catalog.unavailable) {
      checkedThrough.set(latest)
    }
  }
  const loginArgs = agent === 'claude' ? ['auth', 'login'] : agent === 'codex' ? ['login'] : []
  const loginCommand = [agent === 'antigravity' ? 'agy' : agent, ...loginArgs].join(' ')
  async function signIn() {
    const path = await localCommand(app, agent)
    if (!alive || app.workspace() !== workspace) {
      return
    }
    await launchLocalTerminal(app, workspace, group, [path, ...loginArgs].join(' '))
  }
  function pickSkill(skill: AgentJournalSkillRef) {
    drafts.skills.set(sessionId, [
      ...(drafts.skills.get(sessionId) ?? []).filter((row) => row.name !== skill.name),
      skill
    ])
  }
  async function conversation(message: string, action: 'clear' | 'compact', instructions?: string) {
    if (!alive || text() !== message || files().length || sending()) {
      throw new Error(tr('The draft changed. Review it before sending.'))
    }
    if (instructions && !menu.options()?.compactInstructions) {
      throw new Error(tr('This agent does not accept compaction instructions.'))
    }
    if (instructions) {
      checkInstructions(instructions)
    }
    const fields = agentSessionConversationCommandFields(action, {
      instructions,
      ...(action === 'compact' ? { delivery: 'queue-if-active' } : {})
    })
    drafts.mark(sessionId, true)
    try {
      const result = await stream.write(
        'agentSession.conversationCommand',
        fields,
        AGENT_SESSION_CONVERSATION_COMMAND_TIMEOUT_MS
      )
      const value = result.value
      if (
        !isAgentSessionConversationCommandResult(value) ||
        value.state === 'unknown' ||
        value.error
      ) {
        throw new Error(
          isAgentSessionConversationCommandResult(value) && value.error
            ? value.error
            : tr('The host could not confirm the command.')
        )
      }
      if (text() === message) {
        update('')
      }
    } finally {
      drafts.mark(sessionId, false)
    }
  }
  async function send(steer = false) {
    if (!canSend()) {
      return
    }
    if (steer && (!working() || menu.options()?.steering !== 'inject')) {
      throw new Error(tr('Steering is no longer available for this turn.'))
    }
    const message = text()
    const side = parseNativeChatSideChatDraft(message)
    if (side) {
      return history.side(side.question)
    }
    const images = files()
    const slash = /^\/(clear|compact)(?:\s+([\s\S]+))?$/u.exec(message.trim())
    if (slash && !images.length) {
      const action = slash[1] === 'clear' ? 'clear' : 'compact'
      if (!menu.options()?.conversationCommands?.includes(action)) {
        throw new Error(tr('This conversation command is unavailable.'))
      }
      if (action === 'compact') {
        return conversation(message, action, slash[2])
      }
      if (slash[2]) {
        throw new Error(tr('Use /clear without arguments.'))
      }
      app.open({
        kind: 'confirm',
        title: tr('Clear conversation context?'),
        description: tr(
          'The next turn will start without the current context. Earlier messages stay in the transcript.'
        ),
        action: tr('Clear context'),
        run: () => conversation(message, action)
      })
      return
    }
    const request = structuredAgentSessionMessageSendMutation({
      sessionId,
      clientOperationId: operationId(),
      expectedRuntimeFence: stream.fence(),
      body: checkedMessage(
        messageWithFiles(message, images),
        images.filter((row) => row.image),
        drafts.skills.get(sessionId)
      ),
      ...(!steer ? { delivery: 'queue-if-active' } : {})
    })
    dismissed.set(false)
    await receipt.transmit({ request, message, images })
  }
  return {
    name,
    reset,
    sessionId,
    agent,
    group,
    workspace,
    app,
    stream,
    state,
    menu,
    text,
    update,
    files,
    uploads,
    pickSkill,
    sending,
    ready,
    working,
    canSend,
    overLimit,
    receipt,
    rows,
    turns,
    workers,
    prompts,
    history,
    setup,
    needsAccess,
    recheck,
    failure,
    dismissed,
    signIn,
    loginCommand,
    send
  }
}
export type Chat = ReturnType<typeof createChat>
export type ChatProps = { chat: Chat }
