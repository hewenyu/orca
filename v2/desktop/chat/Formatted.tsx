/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Clipboard, View, token } from 'nsh'
import { surfaceScheme } from '../ui/surfaces'
import { TextView, type TextViewMath } from 'nsh/base'
import { ChatAppearance } from './appearance'
import { Label, Tool } from '../ui/controls'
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
  const face = ChatAppearance()
  const content = () => (props.math.display ? `$$\n${props.math.tex}\n$$` : `$${props.math.tex}$`)
  return (
    <View class="flex-row items-center" style={{ gap: 5 }}>
      <TextView
        markdown={content()}
        options={{ math: true, html: false }}
        selectable
        styles={{
          root: face().prose,
          math: face().prose,
          mathBlock: face().prose
        }}
      />
      <If when={props.math.display}>
        <Tool
          name="Copy"
          label={tr('Copy MathML')}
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
  const face = ChatAppearance()
  const heading = (weight = 600, extra = 0) => ({
    ...face().prose,
    fontWeight: weight,
    lineHeight: face().prose.lineHeight + extra
  })
  return (
    <TextView
      testID="chat-markdown"
      style={{ backgroundColor: face().match ? face().background : undefined }}
      markdown={props.text}
      selectable
      links="report"
      options={{ math: true, html: false, streaming: !!props.streaming }}
      onSelectionChange={(event) => props.onSelection?.(event.text)}
      onLinkPress={(event) => props.onLink?.(event.url)}
      renderMath={(math) => (
        <Each of={[surfaceScheme(face().background)]} key={(scheme) => scheme}>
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
        root: face().prose,
        heading: heading(),
        heading1: heading(750, 10),
        heading2: heading(700, 7),
        heading3: heading(650, 4),
        heading4: heading(),
        heading5: heading(),
        heading6: heading(),
        code: {
          ...face().code,
          backgroundColor: face().inline,
          borderWidth: 1,
          borderColor: face().inlineBorder,
          paddingHorizontal: 4,
          borderRadius: 4
        },
        codeBlockCode: face().code,
        blockquote: { ...face().prose, color: face().muted },
        link: { ...face().prose, color: token('focus') },
        table: face().prose
      }}
    />
  )
}
