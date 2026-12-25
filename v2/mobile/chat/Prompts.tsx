/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { computed, effect, Scroll, signal, View } from 'nsh'
import { Input } from 'nsh/base'
import { tr } from '../../desktop/i18n/language'
import {
  isNewerApprovalSubject,
  isPlanApprovalSubject,
  isUrlApprovalSubject
} from '../../../src/shared/agent-session/requests/prompts/agent-session-approval-subject'
import {
  approvalDeclineOptionId,
  APPROVAL_DECLINE_WORDS_MAX_LENGTH
} from '../../../src/shared/agent-session/requests/prompts/agent-session-approval-decline'
import {
  agentSessionPromptQuestions,
  isValidAgentSessionQuestionAnswers
} from '../../../src/shared/agent-session/requests/prompts/agent-session-question-answer'
import type {
  AgentJournalApprovalItem,
  AgentJournalQuestionItem
} from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import { structuredQuestionAnswers } from '../../../src/shared/native-chat/input/questions/structured-agent-question-card'
import { toggleAskOption } from '../../../src/shared/native-chat/input/questions/native-chat-ask-card-rules'
import type { AskAnswerSelection } from '../../../src/shared/native-chat/input/questions/native-chat-ask-answer'
import {
  workerApprovalOfferedDecisions,
  type WorkerApprovalAnswerDecision
} from '../../../src/shared/orchestration/approvals/worker-approval-payload'
import { workerApprovalTimeLeft } from '../../../src/shared/orchestration/approvals/worker-approval-time-left'
import { approvalKey, type Approval } from '../../desktop/chat/workers/feed'
import { terminalOnly } from '../../desktop/chat/workers/approval-list'
import { canAnswer } from '../../desktop/chat/workers/answer'
import type { PendingPrompt } from '../../desktop/chat/requests'
import type { Chat } from './session'
import { PromptOption } from './PromptOption'
import { Action, colors, Field, Group, Label, Warning } from '../ui/controls'

type RequestProps = { chat: Chat; item: PendingPrompt }
const disabled = (chat: Chat) => chat.prompts.busy() || chat.prompts.waiting()
function Question(p: RequestProps & { body: AgentJournalQuestionItem }) {
  const { chat, item, body } = p
  const questions = agentSessionPromptQuestions(body)
  const binding = chat.bind(item.key)
  const picks = signal<AskAnswerSelection[]>(
    binding.initial?.picks ??
      questions.map((q) => ({
        indices: [],
        ...(q.freeTextInput?.initialValue !== undefined || q.freeTextInput?.allowEmpty
          ? { other: q.freeTextInput.initialValue ?? '' }
          : {})
      }))
  )
  function change(i: number, value: AskAnswerSelection) {
    picks.update((rows) => rows.map((row, j) => (j === i ? value : row)))
    binding.change({ picks: picks() })
  }
  const answers = computed(() => {
    const result = structuredQuestionAnswers(questions, picks())
    return result && isValidAgentSessionQuestionAnswers(questions, result) ? result : null
  })
  function answer() {
    const result = answers()
    if (result && !disabled(chat)) {
      chat.prompts.answer(item.key, { kind: 'answers', answers: result })
    }
  }
  return (
    <>
      <Each of={questions}>
        {(q, i) => (
          <View style={{ gap: 8 }}>
            <If when={q().header}>
              <Label ink="sub" size={13}>
                {q().header}
              </Label>
            </If>
            <Label weight={600}>{q().question}</Label>
            <If when={q().multiSelect}>
              <Label size={13} ink="sub">
                {tr('Select all that apply')}
              </Label>
            </If>
            <If when={questions.length > 1 && q().skippable}>
              <Label size={13} ink="sub">
                {tr('You can skip this question.')}
              </Label>
            </If>
            <If when={q().options.length}>
              <Group>
                <Each of={q().options}>
                  {(option, j) => (
                    <PromptOption
                      id={`choice-${i()}-${j()}`}
                      title={option().label}
                      subtitle={option().description}
                      preview={option().preview}
                      selected={picks()[i()].indices.includes(j())}
                      disabled={disabled(chat)}
                      onPress={() => {
                        const last = picks()[i()]
                        const indices = toggleAskOption(last.indices, j(), q().multiSelect)
                        change(i(), {
                          ...last,
                          indices,
                          ...(!q().multiSelect ? { other: undefined } : {})
                        })
                      }}
                    />
                  )}
                </Each>
              </Group>
            </If>
            <If when={q().freeTextQuestionId}>
              <Input
                testID={`answer-${i()}`}
                value={picks()[i()].other ?? ''}
                placeholder={q().freeTextInput?.placeholder || tr('Type an answer')}
                multiline={!!q().freeTextInput?.multiline}
                style={{
                  backgroundColor: colors().raised,
                  height: q().freeTextInput?.multiline ? 80 : 46,
                  fontSize: 16,
                  padding: 10,
                  borderRadius: 12,
                  color: colors().ink
                }}
                onChange={(event) => {
                  const last = picks()[i()]
                  change(i(), {
                    ...last,
                    other: event.value,
                    indices: q().multiSelect ? last.indices : []
                  })
                }}
              />
            </If>
          </View>
        )}
      </Each>
      <Action
        id="submit-answers"
        primary
        title="Submit"
        disabled={!answers() || disabled(chat)}
        onPress={answer}
      />
    </>
  )
}

function Approve(p: RequestProps & { body: AgentJournalApprovalItem }) {
  const { chat, item, body } = p
  const binding = chat.bind(item.key)
  const confirm = signal('')
  const feedback = signal(binding.initial?.feedback ?? '')
  const decline = body.declineFeedback ? approvalDeclineOptionId(body) : undefined
  const subject = body.subject
  const detail = isPlanApprovalSubject(subject)
    ? subject.text
    : isUrlApprovalSubject(subject)
      ? subject.url
      : undefined
  const unsupported = isNewerApprovalSubject(subject)
  const fields = [
    body.description,
    body.blockedPath,
    body.decisionReason,
    body.matchedAskRule?.ruleContent,
    detail,
    body.detail
  ]
  const messages = [...new Set(fields.filter((value): value is string => !!value))]
  effect(() => {
    if (disabled(chat)) {
      confirm.set('')
    }
  })
  return (
    <>
      <Label weight={600}>{body.title}</Label>
      <Each of={messages}>{(value) => <Label size={14}>{value()}</Label>}</Each>
      <If when={body.personOnly}>
        <Label ink="sub" size={13}>
          {tr('Only you can approve this request.')}
        </Label>
      </If>
      <If when={decline}>
        <Field
          id="feedback"
          value={feedback()}
          placeholder="Reason for declining (optional)"
          onChange={(value) => {
            feedback.set(value)
            confirm.set('')
            binding.change({ feedback: value })
          }}
        />
      </If>
      <If
        when={unsupported}
        else={
          <Group>
            <Each of={body.options}>
              {(option, i) => (
                <PromptOption
                  id={option().id === decline ? 'decline' : `approve-${i()}`}
                  title={
                    option().id === decline && feedback().trim()
                      ? tr('Deny and send')
                      : [
                          confirm() === option().id ? tr('Confirm') : '',
                          option().label,
                          option().sessionOnly ? tr('This session') : ''
                        ]
                          .filter(Boolean)
                          .join(' · ')
                  }
                  subtitle={option().description}
                  preview={option().preview}
                  disabled={
                    disabled(chat) ||
                    feedback().length > APPROVAL_DECLINE_WORDS_MAX_LENGTH ||
                    (!!feedback().trim() && option().id !== decline)
                  }
                  onPress={() => {
                    const { id, intent } = option()
                    if (
                      (intent === 'allow_always' || intent === 'reject_always') &&
                      confirm() !== id
                    ) {
                      confirm.set(id)
                      return
                    }
                    confirm.set('')
                    chat.prompts.answer(item.key, {
                      kind: 'option',
                      optionId: id,
                      feedback: feedback().trim() || undefined
                    })
                  }}
                />
              )}
            </Each>
          </Group>
        }
      >
        <Warning message="Review this request on your computer." />
      </If>
    </>
  )
}

function Request(p: RequestProps) {
  const { chat, item } = p
  const { body } = item.row
  return (
    <View testID="request" style={{ gap: 10 }}>
      {body.kind === 'approval' ? (
        <Approve chat={chat} body={body} item={item} />
      ) : (
        <Question chat={chat} body={body} item={item} />
      )}
      <If when={chat.prompts.canCancel()}>
        <Action
          id="cancel-request"
          title="Cancel"
          disabled={disabled(chat)}
          onPress={() => chat.prompts.answer(item.key)}
        />
      </If>
    </View>
  )
}

const labels: Record<WorkerApprovalAnswerDecision, string> = {
  allow: 'Allow',
  deny: 'Deny',
  allowForSession: 'Allow for this session'
}
function Worker(p: { chat: Chat; item: Approval }) {
  const { chat, item } = p
  const { approval } = item
  const summary = approval.summary
  const confirmed = signal(false)
  const now = signal(0)
  const inactive = () =>
    !chat.ready() || !chat.feed.current() || chat.blocked(item) || !canAnswer(item, now())
  effect(() => {
    if (inactive()) {
      confirmed.set(false)
    }
  })
  effect(() => {
    if (!approval.expiresAt || terminalOnly(item)) {
      return
    }
    const tick = () => now.set(Date.now())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  })
  return (
    <View testID="worker-prompt" style={{ gap: 8 }}>
      <Label weight={600}>
        {item.worker.label} · {summary.title}
      </Label>
      <If when={summary.reason}>
        <Label size={14}>{summary.reason}</Label>
      </If>
      <If when={summary.detail}>
        <Label size={14}>{summary.detail}</Label>
      </If>
      <If when={approval.personOnly}>
        <Label ink="sub" size={13}>
          {tr('Only you can approve this request.')}
        </Label>
      </If>
      <If
        when={terminalOnly(item)}
        else={
          <>
            <If when={approval.expiresAt}>
              <Label size={13} ink="sub">
                {tr('Automatic denial in {{time}}', {
                  time: workerApprovalTimeLeft(approval.expiresAt, now()) ?? tr('Expired')
                })}
              </Label>
            </If>
            <Each of={workerApprovalOfferedDecisions(approval)}>
              {(option) => (
                <Action
                  id={`worker-${option()}`}
                  title={
                    option() === 'allowForSession' && confirmed() ? tr('Confirm') : labels[option()]
                  }
                  disabled={inactive()}
                  onPress={() => {
                    if (option() === 'allowForSession' && !confirmed()) {
                      confirmed.set(true)
                      return
                    }
                    confirmed.set(false)
                    chat.answer(item, option())
                  }}
                />
              )}
            </Each>
          </>
        }
      >
        <Label ink="sub">{tr('Open the worker to answer this request in its terminal.')}</Label>
      </If>
    </View>
  )
}
export function Prompts(p: { chat: Chat }) {
  const { chat } = p
  return (
    <If when={chat.prompts.pending().length + chat.feed.pending().length}>
      <Scroll
        style={{ maxHeight: 338, borderTopWidth: 1, borderColor: colors().divider, flexShrink: 1 }}
        contentStyle={{ padding: 14, gap: 20 }}
      >
        <Each of={chat.prompts.pending()} key={(item) => item.key}>
          {(item) => <Request chat={chat} item={item()} />}
        </Each>
        <Each
          of={chat.feed.pending()}
          key={(item) => JSON.stringify([approvalKey(item), item.approval])}
        >
          {(item) => <Worker chat={chat} item={item()} />}
        </Each>
      </Scroll>
    </If>
  )
}
