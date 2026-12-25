/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { computed, Scroll, token } from 'nsh'
import { TextView } from 'nsh/base'
import { tr } from '../i18n/language'
import { Label } from '../ui/controls'
import { ChatAppearance } from './appearance'

export function DraftPreview(props: { value: string }) {
  const face = ChatAppearance()
  const formatted = computed(() => {
    const text = props.value
    if (text.length > 10000 || text.trim().startsWith('/')) {
      return false
    }
    return /(?:^|\n)(?:#{1,6}\s|>\s|[-+*]\s|\d+\.\s)|```|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\[[^\]\n]+\]\(|\$\$|~~.+~~/u.test(
      text
    )
  })
  return (
    <If when={formatted()}>
      <Scroll
        testID="chat-draft-preview"
        style={{ maxHeight: 105, borderBottomWidth: 1, borderColor: token('border') }}
      >
        <TextView
          markdown={props.value}
          links="report"
          options={{ html: false, math: true }}
          renderImage={(image) => <Label ink="muted-foreground">{image.alt || tr('Image')}</Label>}
          style={{ padding: 6, backgroundColor: face().background }}
          styles={{ root: face().prose, code: face().code, codeBlockCode: face().code }}
        />
      </Scroll>
    </If>
  )
}
