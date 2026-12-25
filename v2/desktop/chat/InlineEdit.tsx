/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Clipboard, View, Scroll, Text, List, token, signal, colorScheme } from 'nsh'
import { Button } from 'nsh/base'
import type {
  NativeChatEditFile,
  NativeChatEditLine
} from '../../../src/shared/native-chat/tools/native-chat-edit-model'
import { Icon, Label, Tool } from '../ui/controls'
import { nativeChatEditFilePatchText } from '../../../src/shared/native-chat/tools/native-chat-edit-cards'

export type EditActions = { open: (path: string) => void; run: (job: Promise<unknown>) => void }

function Line(props: { line: NativeChatEditLine }) {
  const diff = () => props.line.kind
  const add = () => diff() === 'add'
  const del = () => diff() === 'del'
  const dark = () => colorScheme() === 'dark'
  const num = (n: number | null) => (n === null ? '    ' : String(n).padStart(4))
  const body = () =>
    `${num(props.line.oldLineNumber)} ${num(props.line.newLineNumber)}  ${add() ? '+' : del() ? '-' : diff() === 'gap' ? '⋯' : ' '} ${props.line.text}`
  return (
    <View
      style={{
        height: 19,
        paddingHorizontal: 8,
        backgroundColor: add()
          ? dark()
            ? '#183525'
            : '#e3fae9'
          : del()
            ? dark()
              ? '#3c1b22'
              : '#ffe8ea'
            : 'transparent'
      }}
    >
      <Text
        style={{
          fontSize: 12,
          fontFamily: 'monospace',
          lineHeight: 19,
          numberOfLines: 1,
          color: token(
            add()
              ? 'positive'
              : del()
                ? 'destructive'
                : diff() === 'gap'
                  ? 'muted-foreground'
                  : 'foreground'
          )
        }}
      >
        {body()}
      </Text>
    </View>
  )
}
export function InlineEdit(props: EditActions & { file: NativeChatEditFile; collapsed?: boolean }) {
  const expanded = signal(!props.collapsed)
  const width = signal(280)
  const cols = () =>
    props.file.lines.reduce((max, item) => Math.max(max, Math.min(item.text.length, 1024)), 0)
  const height = () => Math.min(13, props.file.lines.length) * 19
  return (
    <View
      testID="chat-change"
      onLayout={(event) => width.set(Math.ceil(event.bounds.size.width))}
      style={{ borderRadius: 9, borderWidth: 1, borderColor: token('border'), overflow: 'hidden' }}
    >
      <View class="flex-row items-center" style={{ gap: 7, height: 31, paddingHorizontal: 8 }}>
        <Button
          class="flex-1 min-w-0 flex-row items-center"
          style={{ gap: 6 }}
          onPress={() => expanded.set(!expanded())}
        >
          <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={12} />
          <Label size={12} ink="muted-foreground">
            {props.file.changeKind}
          </Label>
          <Label grow size={13}>
            {props.file.oldPath && props.file.oldPath !== props.file.path
              ? `${props.file.oldPath} → ${props.file.path}`
              : props.file.path}
          </Label>
          <Label size={12} ink="positive">{`+${props.file.added}`}</Label>
          <Label size={12} ink="destructive">{`−${props.file.removed}`}</Label>
        </Button>
        <Tool
          name="Copy"
          size={12}
          side={21}
          label={tr('Copy diff')}
          testID="copy-edit"
          onPress={() =>
            props.run(Clipboard.writeText(nativeChatEditFilePatchText(props.file.lines)))
          }
        />
        <If when={props.file.changeKind !== 'deleted'}>
          <Tool
            name="ArrowUpRight"
            size={13}
            side={21}
            label={tr('Open file')}
            testID="open-edit"
            onPress={() => props.open(props.file.path)}
          />
        </If>
      </View>
      <If when={expanded()}>
        <Scroll horizontal style={{ height: height() }}>
          <List
            each={props.file.lines}
            style={{
              width: Math.max(width() - 2, Math.round((cols() + 17) * 7.5)),
              height: height()
            }}
          >
            {(line) => <Line line={line()} />}
          </List>
        </Scroll>
        <If when={props.file.truncated}>
          <Label ink="muted-foreground" size={12}>
            {tr('Partial patch')}
          </Label>
        </If>
      </If>
    </View>
  )
}
