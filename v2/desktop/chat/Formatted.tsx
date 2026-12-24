/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { Clipboard, View, token, colorScheme } from 'nsh'
import { TextView, type TextViewMath } from 'nsh/base'
import { Geist, Label, Tool } from '../ui/controls'
import { CodeFence } from './CodeFence'

type FormattedProps = {
  text: string
  streaming?: boolean
  onSelection?: (text: string) => void
  onLink?: (link: string) => void
  run: (job: Promise<unknown>) => void
}
async function copyFormula(tex: string) {
  const { renderToString } = await import('katex')
  await Clipboard.writeText(
    renderToString(tex, {
      output: 'mathml',
      displayMode: true,
      maxExpand: 500,
      maxSize: 16,
      trust: false,
      strict: 'ignore'
    })
  )
}
function Formula(props: { math: TextViewMath; run: FormattedProps['run'] }) {
  const content = () => (props.math.display ? `$$\n${props.math.tex}\n$$` : `$${props.math.tex}$`)
  return (
    <View class="flex-row items-center" style={{ gap: 5 }}>
      <TextView
        markdown={content()}
        options={{ math: true, html: false }}
        selectable
        styles={{
          root: { fontSize: 13, color: token('foreground') },
          math: { fontSize: 13, color: token('foreground') },
          mathBlock: { fontSize: 13, color: token('foreground') }
        }}
      />
      <If when={props.math.display}>
        <Tool
          name="Copy"
          label="Copy MathML"
          testID="math-copy"
          size={12}
          side={22}
          onPress={() => props.run(copyFormula(props.math.tex))}
        />
      </If>
    </View>
  )
}
export function Formatted(props: FormattedProps) {
  const heading = { fontSize: 13, fontWeight: 600, lineHeight: 20 }
  const code = { fontSize: 12, lineHeight: 18 }
  return (
    <TextView
      testID="chat-markdown"
      markdown={props.text}
      selectable
      links="report"
      options={{ math: true, html: false, streaming: !!props.streaming }}
      onSelectionChange={(event) => props.onSelection?.(event.text)}
      onLinkPress={(event) => props.onLink?.(event.url)}
      renderMath={(math) => (
        <Each of={[colorScheme()]} key={(scheme) => scheme}>
          {() => <Formula math={math} run={props.run} />}
        </Each>
      )}
      renderImage={(image) => (
        <Label ink="muted-foreground" size={12}>
          {image.alt || 'Image'}
        </Label>
      )}
      renderCodeBlock={(block) => (
        <CodeFence
          code={block.code}
          language={block.language}
          streaming={props.streaming}
          run={props.run}
        />
      )}
      codeBlockActions={[]}
      styles={{
        root: { fontSize: 13, fontFamily: Geist, color: token('foreground'), lineHeight: 20 },
        heading,
        heading1: heading,
        heading2: heading,
        heading3: heading,
        heading4: heading,
        heading5: heading,
        heading6: heading,
        code: { ...code, backgroundColor: token('muted') },
        codeBlockCode: code,
        blockquote: { fontSize: 13, color: token('muted-foreground') },
        link: { color: token('focus'), fontSize: 13 },
        table: { fontSize: 13 }
      }}
    />
  )
}
