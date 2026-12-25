import { tr } from '../i18n/language'
import { computed, effect, untracked, cleanup } from 'nsh'
import {
  pendingStructuredSessionPrompts,
  type StructuredPromptItem
} from '../../../src/shared/agent-session/view/structured-agent-session-message-projection'
import { awaitingCurrentRequestsAuthority } from '../../../src/shared/agent-session/requests/agent-session-current-requests'
import { AGENT_SESSION_PROMPT_CANCEL_RUNTIME_CAPABILITY } from '../../../src/shared/agent-session/lifecycle/stopping/agent-session-stop-capabilities'
import {
  AGENT_SESSION_QUESTION_ANSWERS_RUNTIME_CAPABILITY,
  AGENT_SESSION_QUESTION_ANSWER_ATTACHMENTS_RUNTIME_CAPABILITY
} from '../../../src/shared/agent-session/capabilities/agent-session-runtime-capabilities'
import {
  agentSessionPromptQuestions,
  isValidAgentSessionQuestionAnswers,
  legacyAgentSessionSelectedOptionId,
  type AgentSessionPromptResponse
} from '../../../src/shared/agent-session/requests/prompts/agent-session-question-answer'
import { approvalDeclineOptionId } from '../../../src/shared/agent-session/requests/prompts/agent-session-approval-decline'
import {
  pendingPromptsAllUnanswerableHere,
  isNewerApprovalSubject,
  isUrlApprovalSubject,
  readApprovalUrl,
  URL_APPROVAL_OPEN_OPTION_ID
} from '../../../src/shared/agent-session/requests/prompts/agent-session-approval-subject'
import { openPage } from '../inspector/external'
import { record } from '../shell/records'
import type { replyDrafts } from './replies'
import type { readJournal } from './read-journal'

export type PendingPrompt = { key: string; row: StructuredPromptItem }
export function requests(chat: {
  sessionId: string
  app: {
    workspace: () => string | undefined
    drafts: { replies: ReturnType<typeof replyDrafts> }
    run: (job: Promise<void>) => void
  }
  workspace: string | undefined
  ready: () => boolean
  stream: ReturnType<typeof readJournal>
  rows: { has: (name: string) => boolean }
}) {
  const { app, stream, rows } = chat
  const { state } = stream
  const { replies } = app.drafts
  const busy = () => replies.writing().has(chat.sessionId)
  let active = true
  cleanup(() => {
    active = false
  })
  const waiting = () =>
    !chat.ready() ||
    awaitingCurrentRequestsAuthority(state()) ||
    state().requestMarker?.version !== state().requestAuthority?.version
  const pending = computed(() => {
    const value = state()
    const owner = value.requestAuthority
    return pendingStructuredSessionPrompts({
      journalItems: value.items,
      currentRequests: value.currentRequests,
      actionablePromptIds: value.actionablePromptIds
    }).map((row) => ({
      row,
      key: JSON.stringify([
        value.epoch,
        value.fence,
        owner?.owner,
        owner?.publisher,
        row.itemId,
        row.revision
      ])
    }))
  })
  effect(() => {
    if (!waiting()) {
      const keys = new Set(pending().map((item) => item.key))
      untracked(() => replies.retain(chat.sessionId, keys))
    }
  })
  const checked = (key: string) => {
    stream.fence()
    const match = pending().find((prompt) => prompt.key === key)
    if (!active || !match || waiting() || chat.workspace !== app.workspace()) {
      throw new Error(tr('This request changed. Review the current request.'))
    }
    return match.row
  }
  const canCancel = () => rows.has(AGENT_SESSION_PROMPT_CANCEL_RUNTIME_CAPABILITY)
  const files = () => rows.has(AGENT_SESSION_QUESTION_ANSWER_ATTACHMENTS_RUNTIME_CAPABILITY)
  function fields(item: StructuredPromptItem, response: AgentSessionPromptResponse) {
    const target = { itemId: item.itemId, expectedRevision: item.revision }
    const { body } = item
    if (body.kind === 'approval' && response.kind === 'option') {
      if (
        isNewerApprovalSubject(body.subject) ||
        !body.options.some((row) => row.id === response.optionId)
      ) {
        throw new Error(tr('This option is no longer available.'))
      }
      const feedback =
        response.feedback &&
        body.declineFeedback &&
        response.optionId === approvalDeclineOptionId(body)
          ? response.feedback
          : undefined
      return { ...target, optionId: response.optionId, ...(feedback ? { feedback } : {}) }
    }
    if (body.kind === 'question' && response.kind === 'answers') {
      const { answers } = response
      if (!isValidAgentSessionQuestionAnswers(agentSessionPromptQuestions(body), answers)) {
        throw new Error(tr('Review your answers before submitting.'))
      }
      if (rows.has(AGENT_SESSION_QUESTION_ANSWERS_RUNTIME_CAPABILITY)) {
        return { ...target, answers }
      }
      const optionId = legacyAgentSessionSelectedOptionId(body, answers)
      if (optionId && !answers.some((answer) => answer.attachments?.length)) {
        return { ...target, optionId }
      }
    }
    throw new Error(tr('This host cannot accept that answer.'))
  }
  async function respond(key: string, response?: AgentSessionPromptResponse) {
    if (busy()) {
      return
    }
    const item = checked(key)
    const { body } = item
    replies.mark(chat.sessionId, true)
    try {
      if (!response) {
        if (!canCancel()) {
          throw new Error(tr('Cancel is unavailable for this request.'))
        }
        await stream.write('agentSession.cancel', {
          prompt: { itemId: item.itemId, expectedRevision: item.revision }
        })
        return
      }
      const input = fields(item, response)
      if (
        body.kind === 'approval' &&
        isUrlApprovalSubject(body.subject) &&
        response.kind === 'option' &&
        response.optionId === URL_APPROVAL_OPEN_OPTION_ID
      ) {
        const url = readApprovalUrl(body.subject.url)
        if (!url) {
          throw new Error(tr('Invalid request address.'))
        }
        await openPage(url.href)
        checked(key)
      }
      const method =
        body.kind === 'approval'
          ? 'agentSession.respondToApproval'
          : 'agentSession.respondToQuestion'
      const reply = await stream.write(method, input, 90000, `agentSession.respondTo:${body.kind}`)
      const answer = reply.value
      if (
        !record(answer) ||
        answer.itemId !== item.itemId ||
        !record(answer.resolution) ||
        answer.resolution.state !== 'resolved'
      ) {
        throw new Error(tr('The host did not confirm this response. Check the current request.'))
      }
    } finally {
      replies.mark(chat.sessionId, false)
    }
  }
  const answer = (key: string, response?: AgentSessionPromptResponse) =>
    app.run(respond(key, response))
  const blocksSend = () =>
    pending().length > 0 && !pendingPromptsAllUnanswerableHere(pending().map((item) => item.row))
  return { pending, waiting, busy, answer, files, canCancel, blocksSend }
}
