/* oxlint-disable react/jsx-no-undef -- NSH compiles If as a built-in. */
import {
  Image,
  Text,
  View,
  token,
  context,
  type Accessor,
  type Tokens,
  type JSX,
  type ViewStyle
} from 'nsh'
import { Button, Tooltip } from 'nsh/base'
import Geist from './Geist-Variable.woff2'
import { uiFamily, uiScale } from '../settings/device'
import { ShortcutKeyCombo } from './ShortcutKeyCombo'
import { elevation, tint } from './surfaces'
import { glyphs } from './glyphs.generated'

export { Geist }
export const LabelMetrics = context<
  Accessor<
    | {
        fontFamily: string
        fontSize: number
        lineHeight: number
        colors?: ReadonlyMap<Ink, string>
      }
    | undefined
  >
>(() => undefined)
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
export function Icon(props: {
  name: Glyph
  size?: number
  ink?: Ink
  stroke?: number
  color?: string
}) {
  const metrics = LabelMetrics()
  const size = () =>
    Math.round(
      (props.size ?? 16) * (metrics()?.fontSize === 13 ? 1 : (metrics()?.fontSize ?? 14) / 14)
    )
  return (
    <Image
      src={picture(props.name, size(), props.stroke ?? 2)}
      style={{
        width: size(),
        height: size(),
        flexShrink: 0,
        tintColor:
          props.color ??
          metrics()?.colors?.get(props.ink ?? 'muted-foreground') ??
          token(props.ink ?? 'muted-foreground')
      }}
    />
  )
}
export function Badge(props: {
  label: string
  filled?: boolean
  muted?: boolean
  accent?: boolean
}) {
  return (
    <View
      style={{
        maxWidth: '100%',
        borderWidth: 1,
        borderRadius: 100,
        borderColor: props.filled ? 'transparent' : token('border'),
        backgroundColor: props.filled ? token('muted') : 'transparent',
        paddingHorizontal: 8,
        paddingVertical: 2
      }}
    >
      <Label
        size={11.5}
        weight={500}
        ink={props.accent ? 'notice' : props.muted ? 'muted-foreground' : 'foreground'}
      >
        {props.label}
      </Label>
    </View>
  )
}

type LabelProps = {
  children: JSX.Element
  size?: number
  weight?: number
  ink?: Ink
  grow?: boolean
  lines?: number
  color?: string
  italic?: boolean
  mono?: boolean
}
export function Label(props: LabelProps) {
  const metrics = LabelMetrics()
  const size = () => {
    const base = metrics()?.fontSize
    if (!base) {
      return (props.size ?? 13) * uiScale()
    }
    const tier = Math.max(10, Math.min(13, Math.round(props.size ?? 13)))
    return tier === 13 ? base : Math.round((tier * (base === 13 ? 14 : base)) / 14)
  }
  return (
    <Text
      style={{
        fontFamily: props.mono ? 'Monospace' : metrics()?.fontFamily || uiFamily() || Geist,
        fontStyle: props.italic ? 'italic' : 'normal',
        fontSize: size(),
        fontWeight: props.weight ?? 400,
        lineHeight: Math.round(size() * (metrics() ? 1.54 : 1.4)),
        color:
          props.color ??
          metrics()?.colors?.get(props.ink ?? 'foreground') ??
          token(props.ink ?? 'foreground'),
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
export function Hint(props: { text: string; binding?: string }) {
  return (
    <Tooltip delay={550} class="bg-foreground px-2 py-1 rounded-md">
      <View class="flex-row items-center gap-2">
        <Label size={12} ink="background">
          {props.text}
        </Label>
        <If when={props.binding}>
          {(binding) => <ShortcutKeyCombo binding={binding()} inverse />}
        </If>
      </View>
    </Tooltip>
  )
}
type ToolProps = {
  name: Glyph
  label: string
  testID?: string
  size?: number
  side?: number
  binding?: string
  color?: string
  palette?: { foreground: string; muted: string; border: string; activeLine: string }
  ink?: Ink
  disabled?: boolean
  active?: boolean
  onPress: () => void
}
export function Tool(props: ToolProps) {
  const metrics = LabelMetrics()
  const side = () => Math.max(props.side ?? 26, Math.round((metrics()?.fontSize ?? 0) * 1.32))
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      tooltip={<Hint text={props.label} binding={props.binding} />}
      onPress={props.onPress}
      disabled={props.disabled}
      style={{
        height: side(),
        width: side(),
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        opacity: props.disabled ? 0.35 : 1,
        borderRadius: 8,
        backgroundColor: props.active ? (props.palette?.border ?? token('pill')) : 'transparent'
      }}
      focusVisibleStyle={{ boxShadow: `inset 0 0 0 2px ${token('ring')}` }}
      hoverStyle={{
        backgroundColor: props.palette
          ? props.active
            ? props.palette.border
            : props.palette.activeLine
          : token('hover')
      }}
      activeStyle={{ backgroundColor: props.palette?.border ?? token('selected') }}
    >
      <Icon
        name={props.name}
        size={props.size}
        color={props.color ?? (props.active ? props.palette?.foreground : props.palette?.muted)}
        ink={props.active ? 'foreground' : props.ink}
      />
    </Button>
  )
}

export function Row(props: {
  label: string
  shortcut?: string
  binding?: string
  leading?: JSX.Element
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
      focusVisibleStyle={{ boxShadow: `inset 0 0 0 2px ${token('ring')}` }}
      hoverStyle={{ backgroundColor: token('hover') }}
      activeStyle={{ backgroundColor: token('selected') }}
    >
      {props.leading}
      <If when={props.icon}>
        {(name) => <Icon name={name()} ink={props.danger ? 'destructive' : 'muted-foreground'} />}
      </If>
      <Label grow lines={props.wrap ? 3 : 1} ink={props.danger ? 'destructive' : 'foreground'}>
        {props.label}
      </Label>
      <If when={props.binding}>{(binding) => <ShortcutKeyCombo binding={binding()} />}</If>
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
type ActionVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'link' | 'destructive'

export function Action(props: {
  label: string
  testID?: string
  icon?: Glyph
  trailing?: Glyph
  binding?: string
  variant?: ActionVariant
  primary?: boolean
  danger?: boolean
  disabled?: boolean
  busy?: boolean
  onPress: () => void
}) {
  const variant = () =>
    props.variant ?? (props.danger ? 'destructive' : props.primary ? 'primary' : 'outline')
  const ink = (): Ink => {
    switch (variant()) {
      case 'primary':
        return 'primary-foreground'
      case 'secondary':
        return 'secondary-foreground'
      case 'destructive':
        return 'destructive-foreground'
      case 'link':
        return 'primary'
      case 'ghost':
      case 'outline':
        return 'foreground'
    }
  }
  const fill = () => {
    const role = variant()
    switch (role) {
      case 'link':
      case 'ghost':
        return 'transparent'
      case 'outline':
        return token('background')
      case 'primary':
      case 'secondary':
      case 'destructive':
        return token(role)
    }
  }
  const hover = () => {
    if (variant() === 'link') {
      return 'transparent'
    }
    if (variant() === 'ghost' || variant() === 'outline') {
      return token('accent')
    }
    return tint(token(ink()), fill(), 9)
  }
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled || props.busy}
      onPress={props.onPress}
      class="flex-row items-center justify-center"
      style={{
        minHeight: variant() === 'link' ? 20 : 32,
        paddingHorizontal: variant() === 'link' ? 0 : 12,
        borderRadius: 8,
        maxWidth: '100%',
        borderWidth: 1,
        borderColor: variant() === 'outline' ? token('border') : 'transparent',
        boxShadow: variant() === 'outline' ? elevation.embedded : 'none',
        backgroundColor: fill(),
        opacity: props.disabled && !props.busy ? 0.45 : 1
      }}
      focusVisibleStyle={{ boxShadow: `inset 0 0 0 2px ${token('ring')}` }}
      hoverStyle={{ backgroundColor: hover() }}
    >
      <View
        class="flex-row items-center"
        style={{ gap: 7, opacity: props.busy ? 0 : 1, minWidth: 0, flexShrink: 1 }}
      >
        <If when={props.icon}>{(icon) => <Icon name={icon()} ink={ink()} />}</If>
        <Label color={token(ink())} weight={500}>
          {props.label}
        </Label>
        <If when={props.binding}>
          {(binding) => <ShortcutKeyCombo inverse={variant() === 'primary'} binding={binding()} />}
        </If>
        <If when={props.trailing}>{(icon) => <Icon name={icon()} size={14} ink={ink()} />}</If>
      </View>
      <If when={props.busy}>
        <View style={{ position: 'absolute' }}>
          <Icon name="LoaderCircle" ink={ink()} />
        </View>
      </If>
    </Button>
  )
}
export function Divider() {
  return <View style={{ height: 1, backgroundColor: token('border'), marginVertical: 5 }} />
}
