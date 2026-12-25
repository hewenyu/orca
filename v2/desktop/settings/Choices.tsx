/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, token, type JSX } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { Icon, Label } from '../ui/controls'
import { surfaceScheme, elevation, tint } from '../ui/surfaces'
import { uiScale } from './device'
import { tr } from '../i18n/language'

export type Choice = { value: string; label: string; disabled?: boolean }
type ChoiceProps = {
  id: string
  value: string
  choices: readonly Choice[]
  disabled?: boolean
  change: (value: string) => void
  literal?: boolean
  fill?: boolean
  leading?: JSX.Element
}
function optionText(option: Choice, literal?: boolean) {
  return literal ? option.label : tr(option.label)
}
export const fieldHeight = () => Math.max(28, Math.ceil(24 * uiScale()))
export const fieldSurface = () =>
  surfaceScheme() === 'dark' ? tint(token('foreground'), token('card'), 5) : token('card')
const track = () =>
  tint(token('foreground'), token('background'), surfaceScheme() === 'dark' ? 3 : 4)
const selectedFill = () => (surfaceScheme() === 'dark' ? token('accent') : token('card'))
const controlWidth = () => Math.round(220 * uiScale())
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
        minHeight: fieldHeight(),
        width: props.fill ? undefined : controlWidth(),
        flexGrow: props.fill ? 1 : 0,
        flexShrink: 1,
        minWidth: 0,
        maxWidth: '100%',
        paddingHorizontal: 10,
        paddingVertical: 3,
        gap: 7,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: token('input'),
        backgroundColor: fieldSurface(),
        boxShadow: elevation.embedded,
        opacity: props.disabled ? 0.5 : 1
      }}
      hoverStyle={{ backgroundColor: tint(token('foreground'), fieldSurface(), 5) }}
      focusVisibleStyle={{ borderColor: token('ring') }}
    >
      {props.leading}
      <Label size={13.5} grow>
        {optionText(selected() ?? { value: props.value, label: props.value }, props.literal)}
      </Label>
      <Icon name="ChevronsUpDown" size={14} />
    </Button>
  )
}

export function Segments(props: ChoiceProps) {
  return (
    <View
      class="flex-row items-center"
      style={{
        width: props.fill ? '100%' : Math.max(controlWidth(), props.choices.length * 66),
        minHeight: 34,
        maxWidth: '100%',
        flexShrink: 1,
        padding: 2,
        gap: 1,
        borderWidth: 1,
        borderColor: token('border'),
        borderRadius: 8,
        alignItems: 'stretch',
        backgroundColor: track(),
        boxShadow: elevation.embedded
      }}
    >
      <Each of={props.choices} key={(row) => row.value}>
        {(option) => (
          <Button
            testID={`${props.id}-${option().value}`}
            disabled={props.disabled || option().disabled}
            onPress={() => props.change(option().value)}
            style={{
              backgroundColor: option().value === props.value ? selectedFill() : 'transparent',
              opacity: props.disabled || option().disabled ? 0.5 : 1,
              borderRadius: 6,
              minHeight: 28,
              minWidth: 0,
              flexGrow: 1,
              flexShrink: 1,
              paddingVertical: 3,
              paddingHorizontal: 7,
              alignItems: 'center',
              justifyContent: 'center'
            }}
            hoverStyle={{
              backgroundColor:
                option().value === props.value
                  ? tint(token('foreground'), selectedFill(), 4)
                  : token('hover')
            }}
          >
            <Label
              size={13}
              lines={2}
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
