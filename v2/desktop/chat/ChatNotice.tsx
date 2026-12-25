/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { View, computed, token } from 'nsh'
import { Button } from 'nsh/base'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../../src/shared/agent-session/identity/orca-session-address'
import {
  nativeChatNoticeBlock,
  nativeChatNoticeLook,
  NATIVE_CHAT_NOTICE_COPY
} from '../../../src/shared/native-chat/transcript/notices/native-chat-notice'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { Icon, Label } from '../ui/controls'
import type { ChatProps } from './session'
import { openParty } from './workers/navigate'

function Rule() {
  return <View style={{ height: 1, minWidth: 24, flex: 1, backgroundColor: token('border') }} />
}

export function ChatNotice(
  props: ChatProps & { row: NativeChatMessage; text: string; warning: boolean }
) {
  const fork = computed(() => {
    const block = nativeChatNoticeBlock(props.row.blocks)
    const look = block && nativeChatNoticeLook(block, props.row.id)
    return look?.kind === 'forked-from' && !props.warning ? look : undefined
  })
  function source() {
    const link = fork()
    if (!link || link.sourceMissing || !isOrcaSessionId(link.sourceSessionId)) {
      return
    }
    const { app, agent } = props.chat
    app.run(openParty(app, formatOrcaSessionAddress(link.sourceSessionId), agent))
  }
  return (
    <If
      when={fork()}
      else={
        <View class="flex-row" style={{ gap: 7 }}>
          <View style={{ paddingTop: 2 }}>
            <Icon
              name={props.warning ? 'TriangleAlert' : 'Info'}
              ink={props.warning ? 'notice' : 'muted-foreground'}
              size={14}
            />
          </View>
          <Label
            size={props.warning ? 13 : 12}
            grow
            lines={8}
            ink={props.warning ? 'foreground' : 'muted-foreground'}
          >
            {props.text}
          </Label>
        </View>
      }
    >
      {(link) => (
        <View class="flex-row items-center" style={{ gap: 12, paddingVertical: 8 }}>
          <Rule />
          <If
            when={!link().sourceMissing && isOrcaSessionId(link().sourceSessionId)}
            else={
              <Label size={12} ink="muted-foreground">
                {NATIVE_CHAT_NOTICE_COPY.forkedFromUnknown}
              </Label>
            }
          >
            <Button
              class="flex-row items-center"
              testID="chat-source"
              onPress={source}
              style={{
                maxWidth: '80%',
                minWidth: 0,
                gap: 6,
                flexShrink: 1,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: token('border'),
                backgroundColor: token('muted')
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
            >
              <Icon name="GitFork" size={14} />
              <Label ink="muted-foreground" size={12}>
                {NATIVE_CHAT_NOTICE_COPY.forkedFrom}
              </Label>
              <If when={link().sourceForked}>
                <Label ink="muted-foreground" size={12}>
                  {tr('Fork ·')}
                </Label>
              </If>
              <Label weight={600} size={12}>
                {link().sourceName}
              </Label>
              <Icon name="ChevronRight" size={12} />
            </Button>
          </If>
          <Rule />
        </View>
      )}
    </If>
  )
}
