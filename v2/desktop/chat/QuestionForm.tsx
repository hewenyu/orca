/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { computed, signal, View, token } from 'nsh'
import { Button, Input } from 'nsh/base'
import type { AgentJournalQuestionItem } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import {
  agentSessionPromptQuestions,
  isValidAgentSessionQuestionAnswers,
  type AgentSessionPromptResponse,
  AGENT_SESSION_QUESTION_ANSWER_MAX_BYTES,
  AGENT_SESSION_QUESTION_ANSWER_MAX_ATTACHMENTS
} from '../../../src/shared/agent-session/requests/prompts/agent-session-question-answer'
import type { AskAnswerSelection } from '../../../src/shared/native-chat/input/questions/native-chat-ask-answer'
import { toggleAskOption } from '../../../src/shared/native-chat/input/questions/native-chat-ask-card-rules'
import { structuredQuestionAnswers } from '../../../src/shared/native-chat/input/questions/structured-agent-question-card'
import { Icon, Geist, Tool, Action, Label } from '../ui/controls'
import { Formatted } from './Formatted'

import type { ReplyBinding } from './replies'

export type QuestionProps = {
  binding?: ReplyBinding
  cancel?: () => void
  body: AgentJournalQuestionItem
  disabled: boolean
  answer: (response: AgentSessionPromptResponse) => void
  attach?: (limit: number) => Promise<string[]>
  run: (job: Promise<unknown>) => void
}

export function QuestionForm(props: QuestionProps) {
  const questions = agentSessionPromptQuestions(props.body)
  const picks = signal<AskAnswerSelection[]>(
    props.binding?.initial?.picks ??
      questions.map((question) => ({
        indices: [],
        ...(question.freeTextInput?.initialValue !== undefined || question.freeTextInput?.allowEmpty
          ? { other: question.freeTextInput.initialValue ?? '' }
          : {})
      }))
  )
  const index = signal(props.binding?.initial?.index ?? 0)
  const question = () => questions[index()]
  const selected = () => picks()[index()]
  const uploading = signal(false)
  const disabled = () => props.disabled || uploading()
  const files = () => selected().attachments ?? []
  const tooLong = computed(() =>
    picks().findIndex(
      (item) =>
        item.other &&
        new TextEncoder().encode(item.other).length > AGENT_SESSION_QUESTION_ANSWER_MAX_BYTES
    )
  )
  const valid = computed(() => {
    const answers = structuredQuestionAnswers(questions, picks())
    return answers && tooLong() < 0 && isValidAgentSessionQuestionAnswers(questions, answers)
      ? answers
      : null
  })
  const required = () =>
    picks().findIndex((item, i) => {
      const q = questions[i]
      return (
        !q.skippable &&
        !item.indices.length &&
        !item.attachments?.length &&
        !item.other?.trim() &&
        !(q.freeTextInput?.allowEmpty && item.other !== undefined)
      )
    })
  function remember() {
    props.binding?.change({ picks: picks(), index: index() })
  }
  function change(item: AskAnswerSelection) {
    picks.update((all) => all.map((entry, i) => (i === index() ? item : entry)))
    remember()
  }
  function toggle(option: number) {
    const next = toggleAskOption(selected().indices, option, question().multiSelect)
    change({
      ...selected(),
      indices: next,
      ...(!question().multiSelect ? { other: undefined } : {})
    })
  }
  function input(text: string) {
    change({
      ...selected(),
      other: text,
      indices: question().multiSelect ? selected().indices : []
    })
  }
  async function attach() {
    if (!props.attach || disabled()) {
      return
    }
    uploading.set(true)
    try {
      const paths = await props.attach(
        AGENT_SESSION_QUESTION_ANSWER_MAX_ATTACHMENTS - files().length
      )
      change({ ...selected(), attachments: [...files(), ...paths] })
    } finally {
      uploading.set(false)
    }
  }
  const last = () => index() === questions.length - 1
  function next() {
    if (disabled()) {
      return
    }
    if (!last()) {
      index.update((i) => i + 1)
      remember()
      return
    }
    const answers = valid()
    if (answers) {
      props.answer({ kind: 'answers', answers })
    } else if (required() >= 0) {
      index.set(required())
    }
  }
  return (
    <If when={questions.length}>
      <View testID="chat-question" style={{ gap: 8 }}>
        <View
          class="flex-row bg-muted"
          style={{
            gap: 7,
            marginHorizontal: -10,
            marginTop: -10,
            padding: 11,
            borderTopLeftRadius: 11,
            borderTopRightRadius: 11
          }}
        >
          <Icon name="MessageSquare" />
          <View class="flex-1 min-w-0" style={{ gap: 3 }}>
            <If when={question().header}>
              <Label weight={500} lines={3}>
                {question().header}
              </Label>
            </If>
            <Formatted text={question().question} run={props.run} />
          </View>
          <If when={questions.length > 1}>
            <Label size={11} ink="muted-foreground">{`${index() + 1} / ${questions.length}`}</Label>
          </If>
          <If when={question().multiSelect}>
            <Label size={11} ink="muted-foreground">
              {tr('Choose any')}
            </Label>
          </If>
          <If when={question().skippable}>
            <Label size={11} ink="muted-foreground">
              {tr('Optional')}
            </Label>
          </If>
          <If when={props.cancel}>
            {(cancel) => (
              <Tool
                name="X"
                label={tr('Cancel request')}
                side={20}
                size={13}
                testID="prompt-cancel"
                disabled={disabled()}
                onPress={cancel()}
              />
            )}
          </If>
        </View>
        <Each of={question().options} key={(item) => item.id}>
          {(item, i) => {
            const on = () => selected().indices.includes(i())
            return (
              <View style={{ gap: 5 }}>
                <Button
                  testID={`question-choice-${i()}`}
                  class="flex-row items-center"
                  disabled={disabled()}
                  onPress={() => toggle(i())}
                  style={{
                    gap: 8,
                    minHeight: 31,
                    borderWidth: 1,
                    borderRadius: 10,
                    paddingHorizontal: 11,
                    paddingVertical: 9,
                    borderColor: on() ? token('focus') : 'transparent',
                    backgroundColor: token('muted')
                  }}
                  hoverStyle={{ backgroundColor: token('hover') }}
                >
                  <View
                    class="items-center justify-center bg-background"
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: token('border')
                    }}
                  >
                    <If
                      when={on()}
                      else={
                        <Label size={12} weight={500}>
                          {i() + 1}
                        </Label>
                      }
                    >
                      <Icon
                        size={15}
                        ink="focus"
                        name={question().multiSelect ? 'SquareCheck' : 'CircleCheck'}
                      />
                    </If>
                  </View>
                  <View class="flex-1 min-w-0" style={{ gap: 3 }}>
                    <Label lines={5}>{item().label}</Label>
                    <If when={item().description}>
                      <Label ink="muted-foreground" size={12} lines={12}>
                        {item().description}
                      </Label>
                    </If>
                  </View>
                </Button>
                <If when={on() && item().preview}>
                  <Formatted text={item().preview ?? ''} run={props.run} />
                </If>
              </View>
            )
          }}
        </Each>
        <If when={question().freeTextQuestionId}>
          <Input
            testID="question-input"
            readonly={disabled()}
            multiline={!!question().freeTextInput?.multiline}
            value={selected().other ?? ''}
            placeholder={question().freeTextInput?.placeholder || tr('Type an answer')}
            onChange={(event) => input(event.value)}
            style={{
              height: question().freeTextInput?.multiline ? 65 : 39,
              backgroundColor: token('muted'),
              borderWidth: 1,
              borderColor: token('border'),
              padding: 7,
              borderRadius: 7,
              color: token('foreground'),
              fontSize: 13,
              fontFamily: Geist
            }}
          />
          <If when={tooLong() === index()}>
            <Label size={12} ink="destructive">
              {tr('Keep this answer under 64 KB.')}
            </Label>
          </If>
          <Each of={files()} key={(file) => file}>
            {(file) => (
              <View class="flex-row items-center">
                <Icon name="File" />
                <Label grow size={12}>
                  {file().split('/').pop()}
                </Label>
                <Tool
                  label={tr('Remove')}
                  name="X"
                  side={21}
                  disabled={disabled()}
                  onPress={() =>
                    change({
                      ...selected(),
                      attachments: files().filter((path) => path !== file())
                    })
                  }
                />
              </View>
            )}
          </Each>
        </If>
        <View class="flex-row items-center" style={{ gap: 7 }}>
          <If
            when={
              props.attach &&
              question().freeTextQuestionId &&
              !question().freeTextInput?.typedValue &&
              files().length < AGENT_SESSION_QUESTION_ANSWER_MAX_ATTACHMENTS
            }
          >
            <Tool
              name="Plus"
              label={tr('Add files to answer')}
              disabled={disabled()}
              onPress={() => props.run(attach())}
            />
          </If>
          <View class="flex-1" />
          <If when={index() > 0}>
            <Action
              testID="question-back"
              label={tr('Back')}
              disabled={disabled()}
              onPress={() => {
                index.update((i) => i - 1)
                remember()
              }}
            />
          </If>
          <Action
            testID="question-next"
            label={
              last() && valid()
                ? tr('Submit')
                : last() && required() >= 0
                  ? tr('Review required')
                  : tr('Next')
            }
            primary
            disabled={
              disabled() ||
              tooLong() === index() ||
              (!question().skippable && required() === index()) ||
              (last() && !valid() && required() < 0)
            }
            onPress={next}
          />
        </View>
      </View>
    </If>
  )
}
