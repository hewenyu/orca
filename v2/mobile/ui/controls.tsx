/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import {
  colorScheme,
  Image,
  Text,
  View,
  keyboardFrame,
  safeArea,
  safeAreaInsets,
  Scroll,
  type JSX
} from 'nsh'
import { Button, Input, NavPage } from 'nsh/base'
import { tr } from '../../desktop/i18n/language'
import { Haptics, isAvailable } from 'nsh/mobile'
import { glyphs } from '../../desktop/ui/glyphs.generated'

export function colors() {
  return colorScheme() === 'dark'
    ? {
        base: '#0a0a0a',
        panel: '#171717',
        raised: '#262626',
        divider: '#303030',
        ink: '#fafafa',
        sub: '#acacac',
        muted: '#8f8f8f',
        accent: '#81aaff',
        danger: '#ff9393',
        good: '#65db8c'
      }
    : {
        base: '#ffffff',
        panel: '#fafafa',
        raised: '#f5f5f5',
        divider: '#e5e5e5',
        ink: '#0a0a0a',
        sub: '#525252',
        muted: '#696969',
        accent: '#225be3',
        danger: '#b42318',
        good: '#13733c'
      }
}
type Color = keyof ReturnType<typeof colors>
export type Glyph = keyof typeof glyphs
const icons = new Map<Glyph, string>()
function src(name: Glyph) {
  const old = icons.get(name)
  if (old) {
    return old
  }
  const path = `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90" viewBox="0 0 24 24" stroke="black" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg>`
  const data = `data:image/svg+xml,${encodeURIComponent(path)}`
  icons.set(name, data)
  return data
}
export function Icon(p: { name: Glyph; size?: number; ink?: Color }) {
  return (
    <Image
      src={src(p.name)}
      style={{
        width: p.size ?? 20,
        height: p.size ?? 20,
        tintColor: colors()[p.ink ?? 'ink'],
        flexShrink: 0
      }}
    />
  )
}
export function Label(p: {
  children: JSX.Element
  size?: number
  weight?: number
  ink?: Color
  center?: boolean
  grow?: boolean
  lines?: number
  id?: string
}) {
  return (
    <Text
      testID={p.id}
      style={{
        fontSize: p.size ?? 15,
        fontWeight: p.weight ?? 400,
        lineHeight: Math.round((p.size ?? 15) * 1.35),
        color: colors()[p.ink ?? 'ink'],
        textAlign: p.center ? 'center' : 'left',
        numberOfLines: p.lines,
        flexGrow: p.grow ? 1 : 0,
        minWidth: 0,
        flexShrink: 1
      }}
    >
      {p.children}
    </Text>
  )
}
export function Action(p: {
  id?: string
  title: string
  glyph?: Glyph
  primary?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Button
      testID={p.id}
      accessibilityLabel={tr(p.title)}
      disabled={p.disabled}
      onPress={() => {
        if (isAvailable) {
          Haptics.selection()
        }
        p.onPress()
      }}
      style={{
        height: 48,
        borderRadius: 12,
        backgroundColor: p.primary ? colors().ink : colors().raised,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 16,
        opacity: p.disabled ? 0.5 : 1,
        flexShrink: 0
      }}
      activeStyle={{ opacity: 0.68 }}
    >
      <If when={p.glyph}>
        {(glyph) => <Icon name={glyph()} size={18} ink={p.primary ? 'base' : 'ink'} />}
      </If>
      <Label size={16} weight={600} ink={p.primary ? 'base' : 'ink'}>
        {tr(p.title)}
      </Label>
    </Button>
  )
}
export function Field(p: {
  id: string
  value: string
  placeholder: string
  hidden?: boolean
  disabled?: boolean
  onChange: (v: string) => void
  onSubmit?: () => void
}) {
  return (
    <Input
      testID={p.id}
      placeholder={tr(p.placeholder)}
      masked={p.hidden}
      disabled={p.disabled}
      autoCapitalize="none"
      autoCorrect={false}
      value={p.value}
      onChange={(e) => p.onChange(e.value)}
      onSubmit={p.onSubmit}
      style={{
        height: 48,
        paddingHorizontal: 14,
        backgroundColor: colors().raised,
        borderRadius: 12,
        fontSize: 16,
        color: colors().ink
      }}
    />
  )
}
export function Empty(p: { title: string; glyph: Glyph; message: string }) {
  return (
    <View
      style={{
        flexGrow: 1,
        minHeight: 172,
        justifyContent: 'center',
        alignItems: 'center',
        gap: 8,
        padding: 24
      }}
    >
      <Icon name={p.glyph} size={32} ink="muted" />
      <Label weight={600} size={17} center>
        {tr(p.title)}
      </Label>
      <Label center size={14} ink="sub">
        {tr(p.message)}
      </Label>
    </View>
  )
}

export function Tool(p: {
  id: string
  glyph: Glyph
  label: string
  onPress: () => void
  disabled?: boolean
  ink?: Color
  primary?: boolean
}) {
  return (
    <Button
      testID={p.id}
      accessibilityLabel={tr(p.label)}
      disabled={p.disabled}
      onPress={p.onPress}
      activeStyle={{ opacity: 0.6 }}
      style={{
        width: 44,
        height: 44,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 22,
        opacity: p.disabled ? 0.4 : 1,
        backgroundColor: p.primary ? colors().ink : undefined
      }}
    >
      <Icon name={p.glyph} ink={p.primary ? 'base' : p.ink} />
    </Button>
  )
}

export function Row(p: {
  full?: boolean
  id?: string
  title: string
  subtitle?: string
  glyph?: Glyph
  ink?: Color
  detail?: string
  selected?: boolean
  disabled?: boolean
  onPress?: () => void
}) {
  return (
    <Button
      testID={p.id}
      accessibilityLabel={p.title}
      disabled={p.disabled}
      onPress={() => p.onPress?.()}
      activeStyle={{ backgroundColor: p.onPress ? colors().raised : undefined }}
      style={{
        minHeight: 52,
        backgroundColor: colors().panel,
        flexDirection: 'row',
        gap: 12,
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 12
      }}
    >
      <If when={p.glyph}>{(glyph) => <Icon name={glyph()} size={19} ink={p.ink} />}</If>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Label weight={500} size={16} ink={p.ink} lines={p.full ? undefined : 2}>
          {p.title}
        </Label>
        <If when={p.subtitle}>
          {(text) => (
            <Label ink="sub" size={13} lines={p.full ? undefined : 3}>
              {text()}
            </Label>
          )}
        </If>
      </View>
      <If when={p.detail}>
        {(text) => (
          <Label ink="sub" size={14} lines={2}>
            {text()}
          </Label>
        )}
      </If>
      <If when={p.selected || p.onPress}>
        <Icon
          name={p.selected ? 'Check' : 'ChevronRight'}
          size={17}
          ink={p.selected ? 'accent' : 'muted'}
        />
      </If>
    </Button>
  )
}
export function Group(p: { children: JSX.Element; title?: string }) {
  return (
    <View style={{ gap: 8, flexShrink: 0 }}>
      <If when={p.title}>
        {(title) => (
          <Label ink="sub" size={14} weight={600}>
            {tr(title())}
          </Label>
        )}
      </If>
      <View
        style={{
          backgroundColor: colors().divider,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors().divider,
          overflow: 'hidden',
          gap: 1
        }}
      >
        {p.children}
      </View>
    </View>
  )
}

export function Body(p: { children: JSX.Element }) {
  return (
    <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ flexGrow: 1, padding: 16, gap: 18 }}>
      {p.children}
    </Scroll>
  )
}
function Content(p: { children: JSX.Element; tabs?: boolean; back: boolean }) {
  const insets = safeAreaInsets()
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors().base,
        paddingTop: p.back ? 0 : Math.max(insets().top, safeArea().top),
        paddingLeft: insets().left,
        paddingRight: insets().right,
        paddingBottom: Math.max(
          keyboardFrame().height,
          p.tabs ? 0 : Math.max(insets().bottom, safeArea().bottom)
        )
      }}
    >
      {p.children}
    </View>
  )
}
export function Page(p: {
  children: JSX.Element
  title: string
  back?: () => void
  right?: JSX.Element
  tabs?: boolean
}) {
  return (
    <NavPage
      statusBar={{ foreground: colorScheme() === 'dark' ? 'light' : 'dark' }}
      title={p.title}
      headerVisible={!!p.back}
      headerBackTitle={tr('Back')}
      headerStyle={{ backgroundColor: colors().base, color: colors().ink, tintColor: colors().ink }}
      headerRight={p.right}
      header={
        p.back ? (
          <View
            style={{
              paddingHorizontal: 8,
              height: 54,
              backgroundColor: colors().base,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              borderBottomWidth: 1,
              borderColor: colors().divider
            }}
          >
            <Tool id="back" glyph="ChevronLeft" label="Back" onPress={() => p.back?.()} />
            <Label grow weight={600} size={17} lines={1}>
              {p.title}
            </Label>
          </View>
        ) : undefined
      }
    >
      <Content tabs={p.tabs} back={!!p.back}>
        {p.children}
      </Content>
    </NavPage>
  )
}
export function notice(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}
export function Warning(p: { message: string }) {
  return (
    <If when={p.message}>
      <Label id="phone-error" size={14} ink="danger">
        {tr(p.message)}
      </Label>
    </If>
  )
}
