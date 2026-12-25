/* oxlint-disable react/jsx-no-undef -- If is part of the NSH compiler. */
import { tr } from '../i18n/language'
import { View, signal, token, windowSize, type JSX, type Signal } from 'nsh'
import { Input } from 'nsh/base'
import type { Desktop } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { elevation } from './surfaces'
import { Action, Geist, Label, Tool } from './controls'

export function operation(app: Desktop) {
  const error = signal('')
  function run(task: () => Promise<unknown>) {
    if (app.busy()) {
      return
    }
    const target = app.surface()
    app.busy.set(true)
    error.set('')
    void task()
      .then(() => {
        if (app.surface() === target) {
          app.surface.set(null)
        }
      })
      .catch((cause) => error.set(errorText(cause)))
      .finally(() => app.busy.set(false))
  }
  return { error, run }
}
export function Frame(props: {
  app: Desktop
  title: string
  width?: number
  children: JSX.Element
  error?: string
}) {
  return (
    <View
      class="bg-panel"
      style={{
        width: Math.min(windowSize().width - 40, props.width ?? 512),
        maxHeight: windowSize().height - 40,
        padding: 24,
        gap: 18,
        borderRadius: 11,
        borderWidth: 1,
        borderColor: token('border'),
        boxShadow: elevation.floating
      }}
    >
      <View class="flex-row items-center" style={{ marginTop: -6, marginRight: -12 }}>
        <Label size={16} weight={600} grow>
          {props.title}
        </Label>
        <Tool
          name="X"
          label={tr('Close')}
          testID="close-surface"
          disabled={props.app.busy()}
          onPress={() => props.app.surface.set(null)}
        />
      </View>
      {props.children}
      <If when={props.error}>
        <Label ink="destructive" size={12} lines={4}>
          {props.error}
        </Label>
      </If>
    </View>
  )
}
export function Popup(props: {
  inline?: boolean
  width: number
  x: number
  y: number
  children: JSX.Element
}) {
  return (
    <View
      class="bg-popover"
      style={{
        position: props.inline ? 'relative' : 'absolute',
        left: props.inline
          ? undefined
          : Math.max(8, Math.min(props.x, windowSize().width - props.width - 12)),
        top: props.inline ? undefined : props.y,
        width: props.inline ? '100%' : Math.min(windowSize().width - 16, props.width),
        maxWidth: props.inline ? 440 : undefined,
        maxHeight: props.inline ? '100%' : windowSize().height - props.y - 16,
        flexShrink: props.inline ? 1 : 0,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: token('border'),
        boxShadow: props.inline ? elevation.embedded : elevation.floating,
        overflow: 'hidden'
      }}
    >
      {props.children}
    </View>
  )
}
type FieldProps = {
  label?: string
  testID: string
  value: Signal<string>
  multiline?: boolean
  secret?: boolean
  placeholder?: string
  submit?: () => void
  autoFocus?: boolean
}
export function Field(props: FieldProps) {
  return (
    <View style={{ gap: 6 }}>
      <If when={props.label}>
        <Label size={12} weight={500} ink="muted-foreground">
          {props.label}
        </Label>
      </If>
      <Input
        testID={props.testID}
        value={props.value()}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        masked={props.secret}
        multiline={props.multiline}
        submitBehavior={props.multiline ? 'newline' : undefined}
        style={{
          height: props.multiline ? 88 : 36,
          borderRadius: 8,
          borderColor: token('border'),
          borderWidth: 1,
          paddingHorizontal: 10,
          fontFamily: Geist,
          fontSize: 13,
          backgroundColor: token('background'),
          color: token('foreground'),
          placeholderColor: token('muted-foreground')
        }}
        focusStyle={{ borderColor: token('ring') }}
        onChange={(e) => props.value.set(e.value)}
        onSubmit={() => props.submit?.()}
      />
    </View>
  )
}
export function Footer(props: {
  app: Desktop
  label: string
  submit: () => void
  danger?: boolean
  disabled?: boolean
  children?: JSX.Element
}) {
  return (
    <View class="flex-row items-center gap-2">
      {props.children}
      <View class="flex-1" />
      <Action
        variant="ghost"
        label={tr('Cancel')}
        disabled={props.app.busy()}
        onPress={() => props.app.surface.set(null)}
      />
      <Action
        testID="confirm"
        danger={props.danger}
        primary={!props.danger}
        busy={props.app.busy()}
        label={props.label}
        disabled={props.app.busy() || props.disabled}
        onPress={props.submit}
      />
    </View>
  )
}
