/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { signal, effect, View, token } from 'nsh'
import { Input, Button } from 'nsh/base'
import type {
  AgentJournalApprovalItem,
  AgentJournalPromptOption
} from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import {
  approvalDeclineOptionId,
  APPROVAL_DECLINE_WORDS_MAX_LENGTH
} from '../../../src/shared/agent-session/requests/prompts/agent-session-approval-decline'
import {
  isNewerApprovalSubject,
  isPlanApprovalSubject,
  isUrlApprovalSubject,
  readApprovalUrl,
  URL_APPROVAL_OPEN_OPTION_ID
} from '../../../src/shared/agent-session/requests/prompts/agent-session-approval-subject'
import { Icon, Tool, Label, Geist } from '../ui/controls'
import { RequestDetails, SecuritySurface } from './SecuritySurface'
import { Formatted } from './Formatted'
import { CodeFence } from './CodeFence'
import type { AgentSessionPromptResponse } from '../../../src/shared/agent-session/requests/prompts/agent-session-question-answer'

import type { ReplyBinding } from './replies'

export type ApprovalProps = {
  binding?: ReplyBinding
  cancel?: () => void
  body: AgentJournalApprovalItem
  disabled: boolean
  answer: (response: AgentSessionPromptResponse) => void
  run: (job: Promise<unknown>) => void
}
export function ApprovalForm(props: ApprovalProps) {
  const feedback = signal(props.binding?.initial?.feedback ?? '')
  const confirm = signal<string>()
  effect(() => {
    if (props.disabled) {
      confirm.set(undefined)
    }
  })
  const body = () => props.body
  const decline = () => (body().declineFeedback ? approvalDeclineOptionId(body()) : null)
  const denying = () => !!decline() && !!feedback().trim()
  function edit(value: string) {
    confirm.set(undefined)
    feedback.set(value)
    props.binding?.change({ feedback: value })
  }
  const simple = () =>
    denying() ||
    body().options.every((item) => !item.description && !item.preview && item.label.length < 60)
  function label(option: AgentJournalPromptOption) {
    if (denying()) {
      return tr('Deny and send')
    }
    const session = option.sessionOnly && !/session/iu.test(option.label)
    return [confirm() === option.id && tr('Confirm'), option.label, session && tr('This session')]
      .filter(Boolean)
      .join(' · ')
  }
  const rank = (item: AgentJournalPromptOption) =>
    item.intent === 'allow_once' ? 2 : item.intent === 'allow_always' ? 1 : 0
  const choices = () =>
    denying()
      ? body().options.filter((item) => item.id === decline())
      : simple()
        ? body().options.toSorted((a, b) => rank(a) - rank(b))
        : body().options
  const subject = props.body.subject
  const plan = isPlanApprovalSubject(subject) ? subject : undefined
  const url = isUrlApprovalSubject(subject) ? subject : undefined
  const future = () => isNewerApprovalSubject(body().subject)
  function disabled(item: AgentJournalPromptOption) {
    return (
      props.disabled ||
      future() ||
      (denying() && item.id !== decline()) ||
      feedback().length > APPROVAL_DECLINE_WORDS_MAX_LENGTH ||
      !!(url && item.id === URL_APPROVAL_OPEN_OPTION_ID && !readApprovalUrl(url.url))
    )
  }
  function choose(item: AgentJournalPromptOption) {
    if (disabled(item)) {
      return
    }
    if (
      (item.intent === 'allow_always' || item.intent === 'reject_always') &&
      confirm() !== item.id
    ) {
      confirm.set(item.id)
      return
    }
    confirm.set(undefined)
    props.answer({
      kind: 'option',
      optionId: item.id,
      ...(item.id === decline() && feedback().trim() ? { feedback: feedback() } : {})
    })
  }
  return (
    <SecuritySurface testID="chat-approval">
      <View class="flex-row items-center" style={{ gap: 7 }}>
        <Icon name="ShieldCheck" ink="foreground" />
        <Label grow weight={500} lines={0}>
          {body().title}
        </Label>
        <If when={props.cancel}>
          {(cancel) => (
            <Tool
              name="X"
              label={tr('Cancel request')}
              side={20}
              size={13}
              testID="prompt-cancel"
              disabled={props.disabled}
              onPress={cancel()}
            />
          )}
        </If>
      </View>
      <RequestDetails>
        <If when={body().description}>
          <Label lines={0} ink="muted-foreground">
            {body().description}
          </Label>
        </If>
        <If when={body().blockedPath}>
          <Label mono lines={0} ink="notice" size={12}>
            {body().blockedPath}
          </Label>
        </If>
        <If when={body().decisionReason}>
          <Label lines={0} size={12} ink="muted-foreground">
            {body().decisionReason}
          </Label>
        </If>
        <If when={body().matchedAskRule}>
          {(rule) => (
            <Label size={12} lines={0} ink="muted-foreground">
              {[rule().source, rule().toolName, rule().ruleContent].filter(Boolean).join(' · ')}
            </Label>
          )}
        </If>
        <If when={plan}>{(value) => <Formatted text={value().text} run={props.run} />}</If>
        <If when={url}>
          {(value) => (
            <View style={{ gap: 5 }}>
              <Label weight={600} ink="notice" lines={0}>
                {readApprovalUrl(value().url)?.host || tr('Invalid address')}
              </Label>
              <CodeFence literal language="url" code={value().url} run={props.run} />
            </View>
          )}
        </If>
        <If when={body().detail && body().detail !== plan?.text && body().detail !== url?.url}>
          <CodeFence
            literal
            language={body().toolName || 'Request'}
            code={body().detail || ''}
            run={props.run}
          />
        </If>
        <If when={future()}>
          <Label lines={0} ink="notice">
            {tr('This request needs a newer client. Review it before continuing.')}
          </Label>
        </If>
      </RequestDetails>
      <If when={feedback().length > APPROVAL_DECLINE_WORDS_MAX_LENGTH}>
        <Label ink="destructive" size={12}>
          {tr('Feedback is too long.')}
        </Label>
      </If>
      <View
        style={{
          flexDirection: simple() ? 'row' : 'column',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          gap: 6,
          borderTopWidth: 1,
          borderColor: token('border'),
          paddingTop: 6
        }}
      >
        <If when={decline()}>
          <Input
            multiline
            testID="approval-feedback"
            readonly={props.disabled}
            placeholder={tr('Optional feedback if you decline')}
            value={feedback()}
            onChange={(event) => edit(event.value)}
            style={{
              fontFamily: Geist,
              fontSize: 13,
              height: feedback() ? 48 : 31,
              minWidth: 156,
              flexGrow: 1,
              padding: 6,
              color: token('foreground')
            }}
          />
        </If>
        <If when={denying()}>
          <Button
            testID="approval-clear"
            disabled={props.disabled}
            style={{ alignSelf: 'center', padding: 6 }}
            onPress={() => edit('')}
          >
            <Label size={12} ink="muted-foreground">
              {tr('Cancel')}
            </Label>
          </Button>
        </If>
        <Each of={choices()} key={(option) => option.id}>
          {(option) => {
            const primary = () => denying() || (simple() && option().intent === 'allow_once')
            const ink = () => (primary() ? 'background' : 'foreground')
            const fill = () =>
              primary() ? 'foreground' : option().intent === 'reject_once' ? 'background' : 'muted'
            return (
              <Button
                testID={`approval-option-${body().options.findIndex((item) => item.id === option().id)}`}
                disabled={disabled(option())}
                onPress={() => choose(option())}
                style={{
                  justifyContent: 'center',
                  alignSelf: simple() ? 'center' : 'stretch',
                  gap: 4,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  maxWidth: '100%',
                  minHeight: 26,
                  borderRadius: 8,
                  backgroundColor: token(fill()),
                  borderWidth: 1,
                  borderColor: confirm() === option().id ? token('notice') : 'transparent',
                  opacity: disabled(option()) ? 0.5 : 1
                }}
                hoverStyle={{
                  backgroundColor: token(primary() ? 'primary' : 'accent')
                }}
              >
                <Label weight={500} size={simple() ? 12 : 13} lines={0} ink={ink()}>
                  {label(option())}
                </Label>
                <If when={option().description}>
                  <Label size={12} ink="muted-foreground" lines={0}>
                    {option().description}
                  </Label>
                </If>
                <If when={option().preview}>
                  <Label mono size={12} lines={0}>
                    {option().preview}
                  </Label>
                </If>
              </Button>
            )
          }}
        </Each>
      </View>
    </SecuritySurface>
  )
}
