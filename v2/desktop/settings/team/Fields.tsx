/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { token, View, type JSX, signal, effect, windowSize, untracked } from 'nsh'
import { Input } from 'nsh/base'
import {
  PERSONAL_HARNESS_CATALOG,
  PERSONAL_FIRST_BATCH_HARNESSES
} from '../../../../src/shared/personal/harness-catalog'
import { tr } from '../../i18n/language'
import { Action, Geist, Label, Tool } from '../../ui/controls'
import { errorText } from '../../shell/catalog'
import type { ShellProps } from '../../shell/desktop'
import { Pick } from '../controls'
import { uiScale } from '../device'
import { fieldHeight, fieldSurface } from '../Choices'
import { custom, launchOptions } from './catalog'
import { display } from './copy'
import type { Slot, Roster } from './roster'

const narrow = () => windowSize().width < 918 * Math.min(uiScale(), 1.2)
function Field(props: { inline?: boolean; label: string; children: JSX.Element }) {
  return (
    <View style={{ minWidth: 0, flex: props.inline && !narrow() ? 1 : undefined, gap: 6 }}>
      <Label size={13.5} lines={3} weight={500} ink="muted-foreground">
        {tr(props.label)}
      </Label>
      {props.children}
    </View>
  )
}
function Row(props: { children: JSX.Element }) {
  return (
    <View style={{ flexDirection: narrow() ? 'column' : 'row', gap: 12 }}>{props.children}</View>
  )
}
function Entry(props: {
  id: string
  value: string
  placeholder?: string
  large?: boolean
  mono?: boolean
  change: (next: string) => void
}) {
  return (
    <Input
      testID={props.id}
      value={props.value}
      placeholder={props.placeholder ? tr(props.placeholder) : undefined}
      multiline={props.large ?? false}
      submitBehavior={props.large ? 'newline' : undefined}
      onChange={(e) => props.change(e.value)}
      style={{
        minWidth: 0,
        height: props.large ? Math.round(60 * uiScale()) + 16 : fieldHeight(),
        borderWidth: 1,
        borderRadius: 7,
        paddingHorizontal: 10,
        paddingVertical: props.large ? 7 : 0,
        borderColor: token(props.large ? 'input' : 'border'),
        backgroundColor: fieldSurface(),
        fontFamily: props.mono ? 'monospace' : Geist,
        fontSize: (props.mono ? 12.5 : 13.5) * uiScale(),
        lineHeight: 19 * uiScale(),
        color: token('foreground'),
        placeholderColor: token('muted-foreground')
      }}
      focusStyle={{ borderColor: token('ring') }}
    />
  )
}
const harnesses = PERSONAL_FIRST_BATCH_HARNESSES.map((value) => ({
  value,
  label: PERSONAL_HARNESS_CATALOG[value].displayName
}))

type Props = ShellProps & { team: Roster; slot?: Slot; projectId?: string; close: () => void }
export function Fields(props: Props) {
  const { app, team } = props
  const previous = untracked(() => props.slot)
  const original = previous && display(previous)
  const id = previous?.id ?? `worker-${crypto.randomUUID()}`
  const key = previous?.id ?? 'new'
  const name = signal(original?.name ?? '')
  const fields = launchOptions(app, props.projectId, previous)
  const { model, effort, harness } = fields
  const config = previous?.launchConfig
  const args = signal(config?.extraArgs?.join(' ') ?? '')
  const scope = signal(original?.responsibilities ?? '')
  const error = signal('')
  const busy = signal(false)
  const dirty = () =>
    !previous ||
    name() !== original?.name ||
    harness() !== previous.harness ||
    model() !== (config?.model ?? '') ||
    effort() !== (config?.effort ?? '') ||
    args() !== (config?.extraArgs?.join(' ') ?? '') ||
    scope() !== original?.responsibilities
  effect(() => {
    if (
      previous &&
      !busy() &&
      !dirty() &&
      JSON.stringify(props.slot) !== JSON.stringify(previous)
    ) {
      untracked(props.close)
    }
  })
  function select(next: string) {
    const agent = PERSONAL_FIRST_BATCH_HARNESSES.find((h) => h === next)
    if (!agent || agent === harness()) {
      return
    }
    fields.selectHarness(agent)
    args.set('')
  }
  async function save() {
    if (!dirty() || busy()) {
      return
    }
    busy.set(true)
    error.set('')
    try {
      const changedModel = model() !== config?.model || harness() !== previous?.harness
      const responsibilities =
        previous && scope() === original?.responsibilities ? previous.responsibilities : scope()
      const role = previous?.role ?? 'worker'
      await team.save(
        {
          id,
          name: previous && name() === original?.name ? previous.name : name().trim(),
          harness: harness(),
          role,
          isDictator: role === 'leader',
          responsibilities,
          preferenceNote: responsibilities,
          launchConfig: {
            model: model().trim() || undefined,
            effort: effort().trim() || undefined,
            modelLabel: changedModel ? fields.label() : config?.modelLabel,
            profileName: harness() === previous?.harness ? config?.profileName : undefined,
            extraArgs:
              args() === config?.extraArgs?.join(' ')
                ? config?.extraArgs
                : args().trim().split(/\s+/).filter(Boolean)
          }
        },
        previous
      )
      props.close()
    } catch (e) {
      error.set(errorText(e))
    } finally {
      busy.set(false)
    }
  }
  return (
    <View style={{ gap: 10, paddingVertical: 10 }}>
      <Row>
        <Field inline label="Role name">
          <Entry id={`role-name-${key}`} value={name()} change={name.set} />
        </Field>
        <Field inline label="Harness">
          <Pick
            id={`role-harness-${key}`}
            fill
            literal
            choices={harnesses}
            value={harness()}
            change={select}
          />
        </Field>
      </Row>
      <Row>
        <Field inline label="Model (optional)">
          <View class="flex-row items-center" style={{ gap: 6 }}>
            <Pick
              fill
              literal
              id={`role-model-${key}`}
              value={fields.customModel() ? custom : model()}
              choices={fields.modelChoices()}
              change={fields.selectModel}
            />
            <View
              style={{
                borderRadius: 8,
                borderWidth: 1,
                borderColor: token('input'),
                backgroundColor: fieldSurface()
              }}
            >
              <Tool
                name="RefreshCw"
                side={fieldHeight() - 2}
                size={14}
                ink="foreground"
                label={tr('Refresh models')}
                testID={`role-models-${key}`}
                disabled={fields.loading()}
                onPress={() => void fields.refresh(true)}
              />
            </View>
          </View>
          <If when={fields.customModel()}>
            <Entry
              id={`role-model-custom-${key}`}
              value={model()}
              change={fields.changeModel}
              placeholder="Enter model ID"
            />
          </If>
          <If when={fields.modelHint()}>
            {(hint) => (
              <Label size={12.5} ink="muted-foreground" lines={0}>
                {hint()}
              </Label>
            )}
          </If>
        </Field>
        <Field inline label="Reasoning effort (optional)">
          <View class="flex-row items-center" style={{ gap: 6 }}>
            <Pick
              fill
              literal
              id={`role-effort-${key}`}
              value={fields.customEffort() ? custom : effort()}
              choices={fields.effortChoices()}
              change={fields.selectEffort}
              disabled={!!fields.effortHint()}
            />
            <If when={fields.effortHint() && effort()}>
              <Tool
                name="X"
                label={tr('Clear')}
                testID={`role-effort-clear-${key}`}
                onPress={() => fields.selectEffort('')}
              />
            </If>
          </View>
          <If when={fields.customEffort() && !fields.effortHint()}>
            <Entry
              id={`role-effort-custom-${key}`}
              value={effort()}
              change={effort.set}
              placeholder="Reasoning effort"
            />
          </If>
          <If when={fields.effortHint()}>
            {(hint) => (
              <Label size={12.5} ink="muted-foreground" lines={0}>
                {hint()}
              </Label>
            )}
          </If>
        </Field>
      </Row>
      <Field label="Extra launch args (optional)">
        <Entry
          mono
          id={`role-args-${key}`}
          value={args()}
          change={args.set}
          placeholder="Space-separated, e.g. --verbose"
        />
      </Field>
      <Field label="Responsibilities & scope">
        <Entry large id={`role-scope-${key}`} value={scope()} change={scope.set} />
      </Field>
      <If when={error()}>
        <Label ink="destructive" lines={6}>
          {error()}
        </Label>
      </If>
      <If when={dirty() || previous?.role !== 'leader'}>
        <View class="flex-row items-center" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <Action variant="ghost" label={tr('Cancel')} disabled={busy()} onPress={props.close} />
          <Action
            label={tr('Save')}
            testID={`role-save-${key}`}
            disabled={!name().trim() || busy() || team.saving() || !dirty()}
            primary
            onPress={() => void save()}
          />
        </View>
      </If>
    </View>
  )
}
