/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { Image, View, Text, computed, token, colorScheme } from 'nsh'
import { softMarkColors } from '../../../src/shared/repository/appearance/repo-badge-color'
import type { RepoIcon } from '../../../src/shared/repository/appearance/repo-icon'
import { Geist, Icon, type Glyph } from '../ui/controls'
import { glyphs } from '../ui/glyphs.generated'

function known(name: string): name is Glyph {
  return Object.hasOwn(glyphs, name)
}
export function Badge(props: {
  project: { displayName: string; kind?: string; repoIcon?: RepoIcon | null; badgeColor?: string }
  size?: number
}) {
  const size = () => props.size ?? 16
  const image = computed(() => {
    const icon = props.project.repoIcon
    return icon?.type === 'image' && icon.src.startsWith('data:image/') ? icon.src : undefined
  })
  const glyph = computed(() => {
    const icon = props.project.repoIcon
    if (icon?.type === 'lucide' && known(icon.name)) {
      return icon.name
    }
    if (!icon && props.project.kind === 'folder') {
      return 'Folder'
    }
    return undefined
  })
  const text = () => {
    const icon = props.project.repoIcon
    return icon?.type === 'letters'
      ? icon.text
      : icon?.type === 'emoji'
        ? icon.emoji
        : Array.from(props.project.displayName).slice(0, 2).join('').toUpperCase()
  }
  const colors = computed(() =>
    softMarkColors(props.project.badgeColor, colorScheme() === 'dark' ? 'dark' : 'light')
  )
  const colored = () => props.project.badgeColor && props.project.badgeColor !== '#737373'
  return (
    <View
      class="items-center justify-center"
      style={{
        width: size(),
        height: size(),
        overflow: 'hidden',
        borderRadius: Math.round(size() * 0.26),
        backgroundColor: glyph() ? 'transparent' : colored() ? colors().background : token('badge')
      }}
    >
      <If when={image()}>
        {(src) => <Image src={src()} style={{ width: size(), height: size() }} />}
      </If>
      <If when={glyph()}>{(icon) => <Icon name={icon()} size={size() - 2} />}</If>
      <If when={!glyph() && !image()}>
        <Text
          style={{
            fontFamily: Geist,
            fontSize: Math.round(size() * (props.project.repoIcon?.type === 'emoji' ? 0.75 : 0.55)),
            fontWeight: 600,
            color: colored() ? colors().foreground : token('badge-foreground')
          }}
        >
          {text()}
        </Text>
      </If>
    </View>
  )
}
