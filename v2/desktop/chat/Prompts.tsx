/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Scroll, Picker, View, token } from 'nsh'
import { AGENT_SESSION_ATTACHMENT_MAX_BYTES } from '../../../src/shared/agent-session/agent-session-attachments'
import { Label } from '../ui/controls'
import { upload } from './attachments'
import type { ChatProps } from './session'
import { QuestionForm } from './QuestionForm'
import { ApprovalForm } from './ApprovalForm'
import type { PendingPrompt } from './requests'

function Card(props: ChatProps & { prompt: PendingPrompt }) {
  const { chat } = props
  const { app, sessionId, prompts } = chat
  const { row, key } = props.prompt
  const replies = app.drafts.replies
  const binding = replies.bind(sessionId, key)
  const disabled = () => prompts.busy() || prompts.waiting()
  const approval = row.body.kind === 'approval' ? row.body : undefined
  const question = row.body.kind === 'question' ? row.body : undefined
  async function attach(limit: number) {
    if (disabled() || !prompts.files()) {
      return []
    }
    replies.mark(sessionId, true)
    try {
      const items = await Picker.pickFiles({
        multiple: true,
        limit,
        maxSize: AGENT_SESSION_ATTACHMENT_MAX_BYTES
      })
      const paths: string[] = []
      for (const item of items) {
        if (!item.file || paths.length >= limit) {
          throw new Error(tr('Select files under 50 MB each.'))
        }
        if (prompts.waiting() || !prompts.pending().some((prompt) => prompt.key === key)) {
          throw new Error(tr('This question changed. Review the current request.'))
        }
        paths.push(await upload(app, sessionId, item.file))
      }
      if (prompts.waiting() || !prompts.pending().some((prompt) => prompt.key === key)) {
        throw new Error(tr('This question changed. Review the current request.'))
      }
      return paths
    } finally {
      replies.mark(sessionId, false)
    }
  }
  return (
    <View
      style={
        approval
          ? { marginBottom: 5, gap: 5 }
          : {
              backgroundColor: token('background'),
              gap: 8,
              borderWidth: 1,
              borderColor: token('border'),
              padding: 11,
              borderRadius: 12,
              marginBottom: 5
            }
      }
    >
      <If when={disabled()}>
        <Label size={12} ink="muted-foreground">
          {prompts.waiting() ? tr('Checking request…') : tr('Submitting…')}
        </Label>
      </If>
      <If when={approval}>
        {(value) => (
          <ApprovalForm
            cancel={prompts.canCancel() ? () => prompts.answer(key) : undefined}
            binding={binding}
            body={value()}
            disabled={disabled()}
            answer={(response) => prompts.answer(key, response)}
            run={app.run}
          />
        )}
      </If>
      <If when={question}>
        {(value) => (
          <QuestionForm
            cancel={prompts.canCancel() ? () => prompts.answer(key) : undefined}
            binding={binding}
            body={value()}
            disabled={disabled()}
            attach={prompts.files() ? attach : undefined}
            answer={(response) => prompts.answer(key, response)}
            run={app.run}
          />
        )}
      </If>
    </View>
  )
}
export function Prompts(props: ChatProps) {
  const { chat } = props
  return (
    <If when={chat.prompts.pending().length}>
      <Scroll testID="chat-prompts" style={{ maxHeight: 398, flexShrink: 1 }}>
        <Each of={chat.prompts.pending()} key={(prompt) => prompt.key}>
          {(prompt) => <Card chat={chat} prompt={prompt()} />}
        </Each>
      </Scroll>
    </If>
  )
}
