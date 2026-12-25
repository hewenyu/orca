/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { Image, signal, effect, token } from 'nsh'
import { Button } from 'nsh/base'
import { isCommittedAgentSessionAttachmentPath } from '../../../src/shared/agent-session/agent-session-attachments'
import { record } from '../shell/records'
import { Icon, Label } from '../ui/controls'
import type { ChatProps } from './session'
import { visit } from './links'

export function ChatImage(props: ChatProps & { path?: string; alt?: string }) {
  const uri = signal('')
  const zoom = signal(false)
  const { app } = props.chat
  const label = () => props.alt || props.path?.split('/').pop() || 'Image'
  effect(() => {
    const path = props.path
    uri.set('')
    if (!path || !isCommittedAgentSessionAttachmentPath(path)) {
      return
    }
    const request = new AbortController()
    void app.client
      .call('agentSessionAttachment.read', { path }, 15000, request.signal)
      .then((result) => {
        if (
          !request.signal.aborted &&
          record(result) &&
          result.isImage &&
          typeof result.content === 'string' &&
          typeof result.mimeType === 'string' &&
          /^image\/(?:png|jpeg|gif|webp)$/iu.test(result.mimeType)
        ) {
          uri.set(`data:${result.mimeType};base64,${result.content}`)
        }
      })
      .catch(() => {})
    return () => request.abort()
  })
  return (
    <Button
      class="flex-row items-center"
      style={{
        gap: 5,
        padding: 3,
        borderRadius: 8,
        maxWidth: '100%',
        backgroundColor: token('muted')
      }}
      onPress={() => {
        if (uri()) {
          zoom.set(!zoom())
        } else if (props.path) {
          app.run(visit(props.chat, props.path))
        }
      }}
    >
      <If
        when={uri()}
        else={
          <>
            <Icon name="FileImage" size={14} />
            <Label size={12}>{label()}</Label>
          </>
        }
      >
        <Image
          testID="chat-image"
          src={uri()}
          style={{
            width: zoom() ? 390 : 140,
            height: zoom() ? 270 : 96,
            maxWidth: '100%',
            borderRadius: 6
          }}
        />
      </If>
    </Button>
  )
}
