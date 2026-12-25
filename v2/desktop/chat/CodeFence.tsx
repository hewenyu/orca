/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { Clipboard, Image, Scroll, View, computed, signal, token, colorScheme } from 'nsh'
import { Editor } from 'nsh/base'
import { Label, Tool } from '../ui/controls'
import { language } from '../panes/files'
import { ChatAppearance } from './appearance'
import { mermaid } from './diagram'

type FenceProps = {
  language?: string
  code: string
  run: (job: Promise<unknown>) => void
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
export function CodeFence(props: FenceProps) {
  const face = ChatAppearance()
  const kind = () => props.language?.trim().toLowerCase() || 'text'
  const source = signal(false)
  const figure = computed(() =>
    kind() === 'mermaid' && !props.streaming
      ? mermaid(props.code, colorScheme() === 'dark')
      : undefined
  )
  const height = computed(() =>
    Math.max(34, Math.min(356, props.code.split('\n', 22).length * face().code.lineHeight + 14))
  )
  return (
    <View
      class="min-w-0 bg-muted"
      style={{
        borderRadius: 9,
        borderWidth: 1,
        borderColor: token('border'),
        marginVertical: 4,
        overflow: 'hidden'
      }}
    >
      <View class="flex-row items-center" style={{ height: 29, paddingHorizontal: 8, gap: 5 }}>
        <Label size={11} weight={500} ink="muted-foreground" grow>
          {kind()}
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
          <Editor
            testID="chat-code"
            value={props.code}
            readOnly
            language={syntax(kind())}
            activeLine={false}
            lineNumbers={false}
            folding={false}
            indentGuides={false}
            softWrap={false}
            fontSize={face().code.fontSize}
            lineHeight={face().code.lineHeight}
            fontFamily={face().code.fontFamily}
            style={{ height: height(), width: '100%' }}
            styles={{ content: { backgroundColor: face().inset, color: face().code.color } }}
          />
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
