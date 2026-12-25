/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Clipboard, View, Scroll, Text, List, token, signal, type JSX } from 'nsh'
import { ChatAppearance } from './appearance'
import { Button } from 'nsh/base'
import type {
  NativeChatEditFile,
  NativeChatEditLine
} from '../../../src/shared/native-chat/tools/native-chat-edit-model'
import { Icon, Label, Tool } from '../ui/controls'
import { nativeChatEditFilePatchText } from '../../../src/shared/native-chat/tools/native-chat-edit-cards'

export type EditActions = { open: (path: string) => void; run: (job: Promise<unknown>) => void }

function Line(props: { line: NativeChatEditLine; digits: number }) {
  const face = ChatAppearance()
  const diff = () => props.line.kind
  const add = () => diff() === 'add'
  const del = () => diff() === 'del'
  const sign = () => (add() ? '+' : del() ? '−' : diff() === 'gap' ? '⋯' : ' ')
  const gutter = () =>
    add() ? token('diff-added-gutter') : del() ? token('diff-removed-gutter') : 'transparent'
  const numberStyle = () => ({
    ...face().code,
    color: face().muted,
    width: (props.digits + 2) * face().code.fontSize * 0.65,
    textAlign: 'right' as const,
    paddingRight: 6,
    backgroundColor: gutter(),
    numberOfLines: 1
  })
  return (
    <View
      class="flex-row"
      style={{
        height: face().code.lineHeight,
        backgroundColor: add()
          ? token('diff-added-background')
          : del()
            ? token('diff-removed-background')
            : 'transparent'
      }}
    >
      <Text style={numberStyle()}>{props.line.oldLineNumber ?? ''}</Text>
      <Text style={numberStyle()}>{props.line.newLineNumber ?? ''}</Text>
      <Text
        style={{
          ...face().code,
          paddingHorizontal: 7,
          numberOfLines: 1,
          color: add() ? token('diff-added') : del() ? token('diff-removed') : face().muted
        }}
      >
        {sign()}
      </Text>
      <Text style={{ ...face().code, numberOfLines: 1 }}>{props.line.text}</Text>
    </View>
  )
}
export function InlineEdit(
  props: EditActions & {
    file: NativeChatEditFile
    collapsed?: boolean
    details?: JSX.Element
    bodyOnly?: boolean
  }
) {
  const face = ChatAppearance()
  const digits = () =>
    Math.max(
      2,
      String(
        props.file.lines.reduce(
          (n, line) => Math.max(n, line.oldLineNumber ?? 0, line.newLineNumber ?? 0),
          0
        )
      ).length
    )
  const expanded = signal(!props.collapsed)
  const width = signal(280)
  const cols = () =>
    props.file.lines.reduce((max, item) => Math.max(max, Math.min(item.text.length, 1024)), 0)
  const height = () => Math.min(13, props.file.lines.length) * face().code.lineHeight
  return (
    <View
      testID="chat-change"
      onLayout={(event) => width.set(Math.ceil(event.bounds.size.width))}
      style={{
        width: '100%',
        maxWidth: 620,
        alignSelf: 'flex-start',
        borderRadius: 9,
        borderWidth: 1,
        borderColor: token('border'),
        overflow: 'hidden'
      }}
    >
      <View
        class="flex-row items-center justify-end"
        style={{ gap: 7, minHeight: props.bodyOnly ? 23 : 31, paddingHorizontal: 8 }}
      >
        <If when={!props.bodyOnly}>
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
            <Label size={12} ink="diff-added">{`+${props.file.added}`}</Label>
            <Label size={12} ink="diff-removed">{`−${props.file.removed}`}</Label>
          </Button>
        </If>
        {props.details}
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
      <If when={props.bodyOnly || expanded()}>
        <Scroll horizontal style={{ height: height() }}>
          <List
            each={props.file.lines}
            style={{
              width: Math.max(
                width() - 2,
                Math.round((cols() + 11 + 2 * digits()) * face().code.fontSize * 0.65)
              ),
              height: height()
            }}
          >
            {(line) => <Line line={line()} digits={digits()} />}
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
