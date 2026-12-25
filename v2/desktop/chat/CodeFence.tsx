/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { Clipboard, Image, Scroll, Text, View, computed, signal, colorScheme } from 'nsh'
import { surfaceScheme } from '../ui/surfaces'
import { editorTokens } from '../editor/code-colors'
import { Editor } from 'nsh/base'
import { Label, Tool } from '../ui/controls'
import { language } from '../panes/files'
import { ChatAppearance } from './appearance'
import { mermaid } from './diagram'

type FenceProps = {
  language?: string
  code: string
  run: (job: Promise<unknown>) => void
  literal?: boolean
  streaming?: boolean
}
function syntax(name: string) {
  const known = language(`file.${name}`)
  if (known !== 'plaintext') {
    return known
  }
  if (name === 'bash' || name === 'zsh') {
    return 'shellscript'
  }
  return /^[a-z0-9_+-]{1,32}$/u.test(name) ? name : 'plaintext'
}
const languages: Record<string, string> = {
  typescript: 'TypeScript',
  typescriptreact: 'TypeScript JSX',
  javascript: 'JavaScript',
  javascriptreact: 'JavaScript JSX',
  rust: 'Rust',
  go: 'Go',
  python: 'Python',
  json: 'JSON',
  yaml: 'YAML',
  html: 'HTML',
  css: 'CSS',
  markdown: 'Markdown',
  shellscript: 'Shell',
  cpp: 'C++',
  c: 'C',
  java: 'Java',
  plaintext: 'Plain text',
  text: 'Plain text',
  sql: 'SQL',
  xml: 'XML'
}
export function languageName(name: string) {
  return languages[syntax(name.toLowerCase())] ?? name
}

export function CodeFence(props: FenceProps) {
  const face = ChatAppearance()
  const kind = () => props.language?.trim().toLowerCase() || 'text'
  const inverse = () => surfaceScheme(face().inset) !== colorScheme()
  const spans = computed(() =>
    !props.literal && inverse() ? editorTokens(props.code, syntax(kind()), face().inset) : []
  )
  const source = signal(false)
  const wrap = signal(!!props.literal)
  const figure = computed(() =>
    !props.literal && kind() === 'mermaid' && !props.streaming
      ? mermaid(props.code, surfaceScheme(face().inset) === 'dark')
      : undefined
  )
  const height = computed(() =>
    Math.max(34, Math.min(356, props.code.split('\n', 22).length * face().code.lineHeight + 14))
  )
  return (
    <View
      class="min-w-0"
      style={{
        borderRadius: 9,
        borderWidth: 1,
        borderColor: face().inlineBorder,
        backgroundColor: face().inset,
        marginVertical: 4,
        overflow: 'hidden'
      }}
    >
      <View class="flex-row items-center" style={{ minHeight: 29, paddingHorizontal: 8, gap: 5 }}>
        <Label size={11} weight={500} ink="muted-foreground" grow>
          {props.literal ? props.language : languageName(kind())}
        </Label>
        <If when={figure()}>
          <Tool
            name={source() ? 'Workflow' : 'Code'}
            size={13}
            side={22}
            testID="diagram-source"
            label={source() ? tr('Show diagram') : tr('Show source')}
            onPress={() => source.set(!source())}
          />
        </If>
        <If when={!figure() || source()}>
          <Tool
            name="TextWrap"
            active={wrap()}
            size={14}
            side={22}
            label={tr('Word wrap')}
            onPress={() => wrap.set(!wrap())}
          />
        </If>
        <Tool
          name="Copy"
          label={tr('Copy code')}
          size={13}
          side={22}
          onPress={() => props.run(Clipboard.writeText(props.code))}
        />
      </View>
      <If
        when={!source() ? figure() : undefined}
        else={
          <If
            when={props.literal && wrap()}
            else={
              <Editor
                testID="chat-code"
                value={props.code}
                readOnly
                language={props.literal ? 'plaintext' : syntax(kind())}
                highlighting={!inverse()}
                decorations={spans()}
                activeLine={false}
                lineNumbers={false}
                folding={false}
                indentGuides={false}
                softWrap={wrap()}
                fontSize={face().code.fontSize}
                lineHeight={face().code.lineHeight}
                fontFamily={face().code.fontFamily}
                style={{ height: height(), width: '100%' }}
                styles={{ content: { backgroundColor: face().inset, color: face().code.color } }}
              />
            }
          >
            <View selectable style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
              <Text testID="chat-code" style={{ ...face().code, numberOfLines: 0, minWidth: 0 }}>
                {props.code}
              </Text>
            </View>
          </If>
        }
      >
        {(chart) => (
          <Scroll
            horizontal
            testID="chat-mermaid"
            class="bg-background"
            style={{ height: Math.min(340, chart().height + 18) }}
          >
            <Scroll style={{ maxHeight: 340 }}>
              <Image
                src={chart().uri}
                style={{ width: chart().width, height: chart().height, margin: 6 }}
              />
            </Scroll>
          </Scroll>
        )}
      </If>
    </View>
  )
}
