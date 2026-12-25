/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { View, token, signal, effect } from 'nsh'
import { Input } from 'nsh/base'
import { Action, Geist, Label } from '../ui/controls'
import { tr } from '../i18n/language'
export function EditValue(props: {
  id: string
  value: string
  placeholder?: string
  save: (value: string) => Promise<void>
  disabled?: boolean
  secret?: boolean
  multiline?: boolean
}) {
  const draft = signal<string>()
  const error = signal('')
  const saving = signal(false)
  const original = signal('')
  const stale = () => draft() !== undefined && props.value !== original()
  function reset() {
    draft.set(undefined)
    error.set('')
  }
  effect(() => {
    if (draft() === props.value) {
      reset()
    }
  })
  function submit() {
    const next = draft()
    if (next === undefined || stale() || saving() || props.disabled) {
      return
    }
    saving.set(true)
    error.set('')
    void props
      .save(next)
      .then(reset)
      .catch((cause) =>
        error.set(cause instanceof Error ? cause.message : tr('Unable to save changes.'))
      )
      .finally(() => saving.set(false))
  }
  return (
    <View style={{ gap: 5 }}>
      <View class="flex-row items-center" style={{ gap: 7 }}>
        <Input
          testID={props.id}
          value={draft() ?? props.value}
          placeholder={props.placeholder}
          disabled={saving() || props.disabled}
          masked={props.secret}
          multiline={props.multiline}
          submitBehavior={props.multiline ? 'newline' : undefined}
          onChange={(e) => {
            if (draft() === undefined) {
              original.set(props.value)
            }
            draft.set(e.value)
            error.set('')
          }}
          onSubmit={submit}
          style={{
            flex: 1,
            height: props.multiline ? 90 : 32,
            minWidth: 64,
            borderRadius: 8,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderColor: token('border'),
            color: token('foreground'),
            fontFamily: Geist,
            fontSize: 13,
            backgroundColor: token('background'),
            placeholderColor: token('muted-foreground')
          }}
          focusStyle={{ borderColor: token('ring') }}
        />
        <If when={draft() !== undefined}>
          <Action variant="ghost" label={tr('Cancel')} disabled={saving()} onPress={reset} />
          <Action
            testID={`${props.id}-save`}
            label={tr('Save')}
            disabled={stale() || saving() || props.disabled}
            primary
            onPress={submit}
          />
        </If>
      </View>
      <If when={stale() || error()}>
        <Label ink="destructive" lines={4}>
          {stale() ? tr('Settings changed. Cancel and try again.') : error()}
        </Label>
      </If>
    </View>
  )
}
