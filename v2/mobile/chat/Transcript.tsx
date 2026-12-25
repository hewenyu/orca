/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Clipboard, computed, List, signal, View } from 'nsh'
import { TextView } from 'nsh/base'
import { tr } from '../../desktop/i18n/language'
import { openPage } from '../../desktop/inspector/external'
import { parts, prose, type Part } from '../../desktop/chat/blocks'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { colors, Empty, Label, Row, Tool } from '../ui/controls'
import type { Chat } from './session'

function Details(p: { part: Part }) {
  const expanded = signal(false)
  const call = () => p.part.tool?.call
  const result = () => p.part.tool?.result
  const input = computed(() => {
    const data = call()?.input
    return typeof data === 'string' ? data : JSON.stringify(data, null, 2)
  })
  return (
    <View
      style={{
        borderRadius: 12,
        borderColor: colors().divider,
        borderWidth: 1,
        overflow: 'hidden'
      }}
    >
      <Row
        id="chat-tool"
        title={call()?.name || tr('Output')}
        glyph="Terminal"
        detail={result()?.isError ? tr('Failed') : call()?.state}
        onPress={() => expanded.set(!expanded())}
      />
      <If when={expanded()}>
        <View style={{ padding: 12, gap: 6 }}>
          <If when={input()}>
            <Label size={13} ink="sub">
              {input()}
            </Label>
          </If>
          <If when={result()?.output}>
            <Label size={13} ink={result()?.isError ? 'danger' : 'ink'}>
              {result()?.output}
            </Label>
          </If>
        </View>
      </If>
    </View>
  )
}
function Message(p: { item: NativeChatMessage; chat: Chat }) {
  const blocks = computed(() => parts(p.item))
  const user = () => p.item.role === 'user'
  const title = () =>
    p.item.role === 'assistant'
      ? p.chat.title()
      : tr(
          {
            user: 'You',
            tool: 'Tool',
            reasoning: 'Thinking',
            system: 'System',
            assistant: 'Assistant'
          }[p.item.role]
        )
  const ink = () => ({ fontSize: 16, lineHeight: 24, color: colors().ink })
  return (
    <View
      testID={`message-${p.item.role}`}
      style={{ paddingHorizontal: 16, paddingVertical: 6, gap: 4 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 38 }}>
        <Label ink="sub" size={13} weight={600} grow>
          {title()}
        </Label>
        <If when={prose(p.item)}>
          <Tool
            id="copy-message"
            label="Copy message"
            glyph="Copy"
            ink="muted"
            onPress={() => p.chat.run(Clipboard.writeText(prose(p.item) ?? ''))}
          />
        </If>
      </View>
      <View
        style={{
          gap: 10,
          backgroundColor: user() ? colors().raised : undefined,
          borderRadius: 16,
          padding: user() ? 14 : 0
        }}
      >
        <Each of={blocks()} key="index">
          {(part) => (
            <>
              <If when={part().text}>
                {(text) => (
                  <If when={!user()} else={<Label size={16}>{text()}</Label>}>
                    <TextView
                      testID="response"
                      markdown={text()}
                      selectable
                      links="report"
                      options={{ math: true, html: false, streaming: p.item.state === 'running' }}
                      onLinkPress={(event) => p.chat.run(openPage(event.url))}
                      renderImage={(image) => <Label ink="sub">{image.alt || tr('Image')}</Label>}
                      styles={{
                        root: ink(),
                        heading: { ...ink(), fontWeight: 600 },
                        code: {
                          fontSize: 14,
                          backgroundColor: colors().raised,
                          color: colors().ink
                        },
                        link: { ...ink(), color: colors().accent }
                      }}
                    />
                  </If>
                )}
              </If>
              <If when={part().tool}>
                <Details part={part()} />
              </If>
              <Each of={part().tasks?.tasks}>
                {(task) => (
                  <Row
                    title={task().content}
                    glyph={task().status === 'completed' ? 'CircleCheck' : 'Circle'}
                  />
                )}
              </Each>
              <Each of={part().agents}>
                {(agent) => <Row title={agent().label} detail={agent().state} glyph="Bot" />}
              </Each>
              <If when={part().image}>
                {(image) => <Row title={image().alt ?? tr('Image')} glyph="Image" />}
              </If>
              <If when={part().background}>
                {(task) => <Row title={task().label} detail={task().state} glyph="Activity" />}
              </If>
            </>
          )}
        </Each>
      </View>
    </View>
  )
}
export function Transcript(p: { chat: Chat }) {
  const { chat } = p
  return (
    <If
      when={chat.rows().length}
      else={
        <Empty
          title={chat.ready() ? chat.title() : 'Connecting…'}
          message={chat.ready() ? 'Send a message to start a conversation.' : ''}
          glyph="MessageSquare"
        />
      }
    >
      <List
        testID="timeline"
        each={chat.rows()}
        style={{ flex: 1, minHeight: 0 }}
        initialScrollAtEnd
        maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 60 }}
        keyExtractor={(row) => row.id}
        onLoadMoreAtStart={() => chat.run(chat.stream.older())}
      >
        {(item) => <Message item={item()} chat={chat} />}
      </List>
    </If>
  )
}
