/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, computed, signal, token } from 'nsh'
import { Button } from 'nsh/base'
import type { NativeChatToolPair } from '../../../src/shared/native-chat/tools/native-chat-tool-pairs'
import { nativeChatToolLineView } from '../../../src/shared/native-chat/tools/native-chat-tool-line-view'
import { NATIVE_CHAT_TOOL_ROW_VERB_COPY } from '../../../src/shared/native-chat/tools/native-chat-tool-line-label'
import { nativeChatToolOutputText } from '../../../src/shared/native-chat/tools/native-chat-tool-output'
import type { NativeChatEditFile } from '../../../src/shared/native-chat/tools/native-chat-edit-model'
import { CodeFence } from './CodeFence'
import { ChatImage } from './ChatImage'
import { visit } from './links'
import { InlineEdit } from './InlineEdit'
import { Icon, Label, Action } from '../ui/controls'
import { openPage, webAddress } from '../inspector/external'
import { record } from '../shell/records'
import type { ChatProps } from './session'

function describe(pair: NativeChatToolPair) {
  const { call, result } = pair
  const block = call ?? result
  if (!block) {
    return
  }
  const view = nativeChatToolLineView(block, result)
  const label = view.label
  const failed = view.failed || result?.isError
  const caption = label?.verb
    ? NATIVE_CHAT_TOOL_ROW_VERB_COPY[label.verb]
    : (call?.name ?? 'Tool result')
  const title = label?.target || label?.title || call?.name || view.resultPreview
  const input =
    label?.fullCommand ||
    (typeof call?.input === 'string' ? call.input : JSON.stringify(call?.input, null, 2))
  return { view, label, failed, caption, title, input }
}
type Full = { id: string; text: string; partial: boolean }

export function ToolCard(
  props: ChatProps & { pair: NativeChatToolPair; files?: NativeChatEditFile[] }
) {
  const { app, sessionId } = props.chat
  const detail = computed(() => describe(props.pair))
  const expanded = signal(false)
  const loading = signal(false)
  const full = signal<Full>()
  const call = () => props.pair.call
  const body = () => props.pair.result
  const loaded = () => (full()?.id === body()?.fullOutputItemId ? full() : undefined)
  const output = () => loaded()?.text ?? nativeChatToolOutputText(body()?.output ?? '')
  async function read() {
    const itemId = body()?.fullOutputItemId
    if (!itemId || loading()) {
      return
    }
    loading.set(true)
    try {
      const reply = await app.client.call('agentSession.item', { sessionId, itemId })
      const item = record(reply) ? reply.item : null
      const entry = record(item) && item.itemId === itemId && record(item.body) ? item.body : null
      const payload =
        entry?.kind === 'diff' ? entry.patch : entry?.kind === 'tool-call' ? entry.output : null
      if (!record(payload) || typeof payload.head !== 'string') {
        throw new Error('Tool output is no longer available.')
      }
      full.set({ id: itemId, text: payload.head, partial: payload.truncated === true })
    } finally {
      loading.set(false)
    }
  }
  return (
    <View style={{ gap: 4 }}>
      <Button
        testID="chat-tool"
        class="flex-row items-center"
        style={{ gap: 7, minHeight: 27, paddingHorizontal: 5, borderRadius: 6 }}
        hoverStyle={{ backgroundColor: token('hover') }}
        onPress={() => expanded.set(!expanded())}
      >
        <Icon
          name={
            detail()?.failed
              ? 'CircleX'
              : call()?.state === 'running'
                ? 'CircleDashed'
                : detail()?.label?.command
                  ? 'Terminal'
                  : detail()?.label?.filePath
                    ? 'FileCode'
                    : 'Zap'
          }
          ink={detail()?.failed ? 'destructive' : 'muted-foreground'}
          size={13}
        />
        <Label ink={detail()?.failed ? 'destructive' : 'muted-foreground'}>
          {detail()?.caption}
        </Label>
        <Label grow>{detail()?.title !== detail()?.caption ? detail()?.title : ''}</Label>
        <If when={call()?.endedAs}>
          <Label ink="muted-foreground" size={11}>
            {call()?.endedAs}
          </Label>
        </If>
        <If when={call()?.durationMs !== undefined}>
          <Label
            size={11}
            ink="muted-foreground"
          >{`${((call()?.durationMs ?? 0) / 1000).toFixed(1)}s`}</Label>
        </If>
        <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={12} />
      </Button>
      <If when={expanded()}>
        <View style={{ paddingHorizontal: 6, gap: 5 }}>
          <If when={detail()?.input}>
            <CodeFence
              run={app.run}
              language={
                detail()?.label?.commandLanguage || (detail()?.label?.command ? 'bash' : 'json')
              }
              code={detail()?.input || ''}
            />
          </If>
          <If when={output()}>
            <CodeFence run={app.run} language="output" code={output()} />
          </If>
          <If when={body()?.fullOutputItemId && !loaded()}>
            <Action
              label={loading() ? 'Loading…' : 'Show full output'}
              disabled={loading()}
              onPress={() => app.run(read())}
            />
          </If>
          <If when={loaded()?.partial}>
            <Label ink="muted-foreground" size={12}>
              Output truncated by the host
            </Label>
          </If>
          <Each of={call()?.outputImagePaths ?? []}>
            {(path) => <ChatImage chat={props.chat} path={path()} />}
          </Each>
          <Each of={detail()?.view.results.filter((row) => webAddress(row.url)) ?? []}>
            {(link) => (
              <Button onPress={() => app.run(openPage(link().url))}>
                <Label ink="focus" size={12}>
                  {link().title || link().url}
                </Label>
              </Button>
            )}
          </Each>
        </View>
      </If>
      <Each of={props.files ?? []}>
        {(file) => (
          <InlineEdit
            open={(path) => app.run(visit(props.chat, path, true))}
            run={app.run}
            file={file()}
          />
        )}
      </Each>
    </View>
  )
}
