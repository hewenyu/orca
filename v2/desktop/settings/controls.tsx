/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import type { SwitchKey } from './device'
import { View, token, windowSize, type JSX } from 'nsh'
import { Button, Switch } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { Action, Icon, Label, type Glyph } from '../ui/controls'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'

export function Title(props: { title: string; subtitle?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Label weight={600} size={24} lines={2}>
        {tr(props.title)}
      </Label>
      <If when={props.subtitle}>
        {(note) => (
          <Label ink="muted-foreground" lines={5} size={14}>
            {tr(note())}
          </Label>
        )}
      </If>
    </View>
  )
}

export function Group(props: { title?: string; children: JSX.Element; note?: string }) {
  return (
    <View style={{ gap: 11 }}>
      <If when={props.title}>
        {(title) => (
          <Label weight={600} size={15} lines={2}>
            {tr(title())}
          </Label>
        )}
      </If>
      <View
        style={{
          borderWidth: 1,
          borderRadius: 16,
          borderColor: token('border'),
          backgroundColor: token('card'),
          paddingHorizontal: 20,
          overflow: 'hidden'
        }}
      >
        {props.children}
      </View>
      <If when={props.note}>
        {(note) => (
          <Label ink="muted-foreground" size={12} lines={6}>
            {tr(note())}
          </Label>
        )}
      </If>
    </View>
  )
}

type LineProps = {
  title: string
  description?: string
  first?: boolean
  icon?: Glyph
  children?: JSX.Element
  label?: string
}
function Caption(props: LineProps) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <Label weight={500} size={14} lines={4}>
        {props.label ?? tr(props.title)}
      </Label>
      <If when={props.description}>
        {(text) => (
          <Label size={12.5} ink="muted-foreground" lines={9}>
            {tr(text())}
          </Label>
        )}
      </If>
    </View>
  )
}

export function Line(props: LineProps & { stack?: boolean }) {
  const compact = () => props.stack || windowSize().width < 940
  return (
    <View
      style={{
        minHeight: 47,
        gap: compact() ? 9 : 16,
        paddingVertical: 8.5,
        flexDirection: compact() ? 'column' : 'row',
        alignItems: compact() ? 'stretch' : 'center',
        borderTopWidth: props.first ? 0 : 1,
        borderColor: token('border')
      }}
    >
      <View
        class="flex-row items-center"
        style={{ minWidth: 0, flex: compact() ? undefined : 1, gap: 13 }}
      >
        <If when={props.icon}>
          {(icon) => (
            <View
              class="items-center justify-center"
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                borderColor: token('border'),
                borderWidth: 1,
                backgroundColor: token('panel')
              }}
            >
              <Icon name={icon()} size={16} />
            </View>
          )}
        </If>
        <Caption title={props.title} label={props.label} description={props.description} />
      </View>
      {props.children}
    </View>
  )
}

export function LinkRow(
  props: LineProps & { id: string; onPress: () => void; disabled?: boolean; summary?: string }
) {
  return (
    <Button
      testID={props.id}
      disabled={props.disabled}
      onPress={props.onPress}
      accessibilityLabel={props.label ?? tr(props.title)}
      style={{ opacity: props.disabled ? 0.5 : 1, borderRadius: 6 }}
      hoverStyle={{ backgroundColor: token('hover') }}
    >
      <Line
        first={props.first}
        label={props.label}
        title={props.title}
        description={props.description}
        icon={props.icon}
      >
        <View class="flex-row items-center" style={{ gap: 12, maxWidth: '44%' }}>
          <If when={props.summary}>
            {(value) => (
              <Label ink="muted-foreground" lines={2} size={12.5}>
                {value()}
              </Label>
            )}
          </If>
          <Icon name="ChevronRight" size={16} />
        </View>
      </Line>
    </Button>
  )
}

export function Toggle(
  props: LineProps & {
    id: string
    checked: boolean
    onChange: (value: boolean) => void
    disabled?: boolean
  }
) {
  return (
    <Line title={props.title} description={props.description} first={props.first} icon={props.icon}>
      <Switch
        testID={props.id}
        accessibilityLabel={tr(props.title)}
        checked={props.checked}
        hitSlop={5}
        style={{ opacity: props.disabled ? 0.5 : 1, width: 36, height: 20 }}
        trackStyle={{
          width: 36,
          height: 20,
          borderRadius: 10,
          padding: 2,
          backgroundColor: props.checked ? token('foreground') : token('input')
        }}
        thumbStyle={{
          width: 16,
          height: 16,
          borderRadius: 8,
          marginLeft: props.checked ? 16 : 0,
          backgroundColor: token('background')
        }}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.checked)}
      />
    </Line>
  )
}

export function HostToggle(
  props: LineProps & ShellProps & { name: string; id?: string; disabled?: boolean }
) {
  const store = props.app.settings
  return (
    <Toggle
      title={props.title}
      description={props.description}
      icon={props.icon}
      first={props.first}
      id={props.id ?? `settings-${props.name}`}
      checked={store.checked(props.name)}
      disabled={store.saving(props.name) || props.disabled}
      onChange={(value) => store.set(props.name, value)}
    />
  )
}

export type Choice = { value: string; label: string; disabled?: boolean }
type ChoiceProps = {
  id: string
  value: string
  choices: readonly Choice[]
  disabled?: boolean
  change: (value: string) => void
  literal?: boolean
}
function optionText(option: Choice, literal?: boolean) {
  return literal ? option.label : tr(option.label)
}
export function Pick(props: ChoiceProps) {
  function open() {
    void Menu.popup(
      props.choices.map((row) => ({
        label: optionText(row, props.literal),
        checked: row.value === props.value,
        disabled: row.disabled,
        onSelect: () => props.change(row.value)
      }))
    )
  }
  const selected = () => props.choices.find((option) => option.value === props.value)
  return (
    <Button
      testID={props.id}
      class="flex-row items-center"
      onPress={open}
      disabled={props.disabled}
      style={{
        minHeight: 29,
        maxWidth: 320,
        paddingHorizontal: 12,
        gap: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: token('border'),
        backgroundColor: token('background'),
        opacity: props.disabled ? 0.5 : 1
      }}
      hoverStyle={{ backgroundColor: token('hover') }}
    >
      <Label size={13.5} lines={2}>
        {optionText(selected() ?? { value: props.value, label: props.value }, props.literal)}
      </Label>
      <Icon name="ChevronDown" size={14} />
    </Button>
  )
}

export function Segments(props: ChoiceProps) {
  return (
    <View
      class="flex-row items-center"
      style={{
        padding: 3,
        gap: 1,
        borderWidth: 1,
        borderColor: token('border'),
        borderRadius: 9,
        flexWrap: 'wrap'
      }}
    >
      <Each of={props.choices} key={(row) => row.value}>
        {(option) => (
          <Button
            testID={`${props.id}-${option().value}`}
            disabled={props.disabled || option().disabled}
            onPress={() => props.change(option().value)}
            style={{
              backgroundColor: option().value === props.value ? token('muted') : 'transparent',
              borderRadius: 6,
              minHeight: 22,
              paddingHorizontal: 11,
              justifyContent: 'center'
            }}
            hoverStyle={{ backgroundColor: token('hover') }}
          >
            <Label
              size={12}
              weight={option().value === props.value ? 500 : 400}
              ink={option().value === props.value ? 'foreground' : 'muted-foreground'}
            >
              {optionText(option(), props.literal)}
            </Label>
          </Button>
        )}
      </Each>
    </View>
  )
}

export function LocalToggle(props: LineProps & ShellProps & { name: SwitchKey }) {
  const d = props.app.prefs.device
  return (
    <Toggle
      first={props.first}
      title={props.title}
      description={props.description}
      icon={props.icon}
      id={`settings-${props.name}`}
      checked={d.flag(props.name)}
      onChange={(value) => d.enable(props.name, value)}
    />
  )
}
export function Adjust(
  props: ShellProps & {
    name: Parameters<ShellProps['app']['prefs']['device']['size']>[0]
    step?: number
    divisor?: number
    unit?: string
    reset?: number
  }
) {
  const d = props.app.prefs.device
  const change = (direction: number) =>
    d.adjust(props.name, d.size(props.name) + direction * (props.step ?? 1))
  return (
    <View class="flex-row items-center" style={{ gap: 8 }}>
      <Action testID={`settings-${props.name}-down`} label="−" onPress={() => change(-1)} />
      <Label
        weight={500}
        size={13}
      >{`${d.size(props.name) / (props.divisor ?? 1)}${props.unit ?? ''}`}</Label>
      <Action testID={`settings-${props.name}-up`} label="+" onPress={() => change(1)} />
      <If when={props.reset !== undefined}>
        <Action
          label={tr('Reset')}
          testID={`settings-${props.name}-reset`}
          onPress={() => {
            if (props.reset !== undefined) {
              d.adjust(props.name, props.reset)
            }
          }}
        />
      </If>
    </View>
  )
}

export function LocalPick(props: ShellProps & { name: 'terminalFont' | 'uiFont' | 'chatFont' }) {
  const d = props.app.prefs.device
  return (
    <Pick
      id={`settings-${props.name}`}
      value={d.choice(props.name)}
      choices={d.picks[props.name].map((entry) => ({ label: entry, value: entry }))}
      change={(val) => d.choose(props.name, val)}
    />
  )
}
