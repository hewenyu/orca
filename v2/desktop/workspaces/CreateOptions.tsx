/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { signal, token, View, type Signal } from 'nsh'
import { Button, Switch } from 'nsh/base'
import { Pick } from '../settings/controls'
import { tr } from '../i18n/language'
import { Field } from '../ui/dialog'
import { Icon, Label, Row } from '../ui/controls'
import type { SparsePreset } from './presets'
import type { ShellProps } from '../shell/desktop'

export function CreateOptions(
  props: ShellProps & {
    git: boolean
    grouped: boolean
    invalid: boolean
    presets: SparsePreset[]
    sparse: Signal<string>
    hooks: Signal<boolean | undefined>
    comment: Signal<string>
    more: Signal<boolean>
    submit: () => void
  }
) {
  const { app, hooks, comment, sparse, more, submit } = props
  const advanced = signal(false)
  return (
    <>
      <Button
        class="flex-row items-center gap-2"
        testID="workspace-advanced"
        style={{ height: 28 }}
        onPress={() => advanced.update((v) => !v)}
      >
        <Label weight={500} size={12}>
          {tr('Advanced')}
        </Label>
        <Icon name={advanced() ? 'ChevronUp' : 'ChevronDown'} size={13} />
      </Button>
      <If when={advanced()}>
        <If when={!props.grouped}>
          <Field label={tr('Comment')} value={comment} testID="comment" />
        </If>
        <If when={props.git && props.presets.length > 0}>
          <View class="flex-row items-center" style={{ gap: 7 }}>
            <Label grow>{tr('Sparse checkout')}</Label>
            <Pick
              id="create-preset"
              value={sparse()}
              literal
              choices={[
                { value: '', label: tr('All files') },
                ...props.presets.map((p) => ({ value: p.id, label: p.name }))
              ]}
              change={(v) => sparse.set(v)}
            />
          </View>
        </If>
        <If
          when={props.git}
          else={
            <Row
              label={tr('Run project setup hooks')}
              icon={hooks() ? 'SquareCheck' : 'Square'}
              onPress={() => hooks.set(!hooks())}
            />
          }
        >
          <View class="flex-row items-center" style={{ gap: 7 }}>
            <Label grow>{tr('Run project setup hooks')}</Label>
            <Pick
              id="create-setup"
              value={hooks() === undefined ? 'inherit' : hooks() ? 'run' : 'skip'}
              choices={[
                { value: 'inherit', label: tr('Project default') },
                { value: 'run', label: tr('Run once') },
                { value: 'skip', label: tr('Skip setup') }
              ]}
              change={(v) => hooks.set(v === 'inherit' ? undefined : v === 'run')}
            />
          </View>
        </If>
      </If>
      <View class="flex-row items-center" style={{ marginTop: 10 }}>
        <Switch
          checked={more()}
          onChange={(event) => more.set(event.checked)}
          accessibilityLabel={tr('Create more')}
          class="flex-row items-center gap-2"
          trackClass="w-9 h-5 p-0.5 rounded-full bg-border checked:bg-primary"
          thumbClass="w-4 h-4 rounded-full bg-background checked:translate-x-4"
        >
          <Label size={12} ink="muted-foreground">
            {tr('Create more')}
          </Label>
        </Switch>
        <View class="flex-1" />
        <Button
          testID="confirm"
          disabled={app.busy() || props.invalid}
          onPress={submit}
          class="flex-row items-center gap-3 bg-primary rounded-lg"
          style={{
            height: 33,
            paddingHorizontal: 12,
            opacity: app.busy() || props.invalid ? 0.6 : 1
          }}
        >
          <Label weight={500} ink="primary-foreground" size={12}>
            {app.busy() ? tr('Creating…') : tr('Create')}
          </Label>
          <View
            style={{
              borderColor: token('subtle'),
              borderWidth: 1,
              borderRadius: 4,
              paddingHorizontal: 4
            }}
          >
            <Label size={10} ink="primary-foreground">
              {tr('Ctrl ↵')}
            </Label>
          </View>
        </Button>
      </View>
    </>
  )
}
