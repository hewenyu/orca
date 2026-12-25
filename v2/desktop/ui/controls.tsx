/* oxlint-disable react/jsx-no-undef -- NSH compiles If as a built-in. */
import { Image, Text, View, token, type Tokens, type JSX, type ViewStyle } from 'nsh'
import { Button, Tooltip } from 'nsh/base'
import Geist from './Geist-Variable.woff2'
import { uiFamily, uiScale } from '../settings/device'
import { glyphs } from './glyphs.generated'

export { Geist }
export type Ink = Exclude<keyof Tokens, 'radius'>
export type Glyph = keyof typeof glyphs
const icons = new Map<string, string>()
function picture(name: Glyph, size: number, stroke: number) {
  const key = `${name}:${size}:${stroke}`
  const cached = icons.get(key)
  if (cached) {
    return cached
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 3}" height="${size * 3}" viewBox="0 0 24 24" stroke="black" fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg>`
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`
  icons.set(key, uri)
  return uri
}
export function Icon(props: { name: Glyph; size?: number; ink?: Ink; stroke?: number }) {
  return (
    <Image
      src={picture(props.name, props.size ?? 14, props.stroke ?? 1.8)}
      style={{
        width: props.size ?? 14,
        height: props.size ?? 14,
        flexShrink: 0,
        tintColor: token(props.ink ?? 'muted-foreground')
      }}
    />
  )
}
type LabelProps = {
  children: JSX.Element
  size?: number
  weight?: number
  ink?: Ink
  grow?: boolean
  lines?: number
}
export function Label(props: LabelProps) {
  return (
    <Text
      style={{
        fontFamily: uiFamily() || Geist,
        fontSize: (props.size ?? 13) * uiScale(),
        fontWeight: props.weight ?? 400,
        lineHeight: Math.round((props.size ?? 13) * 1.4 * uiScale()),
        color: token(props.ink ?? 'foreground'),
        flexGrow: props.grow ? 1 : 0,
        minWidth: 0,
        flexShrink: 1,
        numberOfLines: props.lines ?? 1
      }}
    >
      {props.children}
    </Text>
  )
}
export function Hint(props: { text: string }) {
  return (
    <Tooltip delay={550} class="bg-foreground px-2 py-1 rounded-md">
      <Label size={12} ink="background">
        {props.text}
      </Label>
    </Tooltip>
  )
}
type ToolProps = {
  name: Glyph
  label: string
  testID?: string
  size?: number
  side?: number
  ink?: Ink
  disabled?: boolean
  active?: boolean
  onPress: () => void
}
export function Tool(props: ToolProps) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      tooltip={<Hint text={props.label} />}
      onPress={props.onPress}
      disabled={props.disabled}
      style={{
        height: props.side ?? 26,
        width: props.side ?? 26,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        opacity: props.disabled ? 0.35 : 1,
        borderRadius: 8,
        backgroundColor: props.active ? token('pill') : 'transparent'
      }}
      hoverStyle={{ backgroundColor: token('hover') }}
      activeStyle={{ backgroundColor: token('selected') }}
    >
      <Icon name={props.name} size={props.size} ink={props.active ? 'foreground' : props.ink} />
    </Button>
  )
}

export function Row(props: {
  label: string
  shortcut?: string
  wrap?: boolean
  icon?: Glyph
  disabled?: boolean
  active?: boolean
  danger?: boolean
  testID?: string
  onPress: () => void
  style?: ViewStyle
}) {
  return (
    <Button
      testID={props.testID}
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        ...(props.wrap ? { minHeight: 32, paddingVertical: 5 } : { height: 28 }),
        paddingHorizontal: 9,
        gap: 8,
        borderRadius: 8,
        opacity: props.disabled ? 0.45 : 1,
        backgroundColor: props.active ? token('selected') : 'transparent',
        ...props.style
      }}
      hoverStyle={{ backgroundColor: token('hover') }}
      activeStyle={{ backgroundColor: token('selected') }}
    >
      <If when={props.icon}>
        {(name) => <Icon name={name()} ink={props.danger ? 'destructive' : 'muted-foreground'} />}
      </If>
      <Label grow lines={props.wrap ? 3 : 1} ink={props.danger ? 'destructive' : 'foreground'}>
        {props.label}
      </Label>
      <If when={props.shortcut}>
        <View style={{ flexShrink: 0 }}>
          <Label size={11} ink="muted-foreground">
            {props.shortcut}
          </Label>
        </View>
      </If>
    </Button>
  )
}
export function Action(props: {
  label: string
  testID?: string
  primary?: boolean
  danger?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Button
      testID={props.testID}
      disabled={props.disabled}
      onPress={props.onPress}
      style={{
        height: 31,
        paddingHorizontal: 13,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: token(props.primary ? 'primary' : props.danger ? 'destructive' : 'border'),
        backgroundColor: token(
          props.primary ? 'primary' : props.danger ? 'destructive' : 'background'
        ),
        opacity: props.disabled ? 0.45 : 1
      }}
      hoverStyle={{ opacity: 0.84 }}
    >
      <Label ink={props.primary || props.danger ? 'primary-foreground' : 'foreground'} weight={500}>
        {props.label}
      </Label>
    </Button>
  )
}
export function Divider() {
  return <View style={{ height: 1, backgroundColor: token('border'), marginVertical: 5 }} />
}
