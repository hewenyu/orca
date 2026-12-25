/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { token, View, type JSX, signal, effect, cleanup, windowSize, untracked } from 'nsh'
import { Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import {
  PERSONAL_HARNESS_CATALOG,
  PERSONAL_FIRST_BATCH_HARNESSES,
  toOrcaAgentId,
  type PersonalHarnessId
} from '../../../../src/shared/personal/harness-catalog'
import { tr } from '../../i18n/language'
import { Action, Geist, Label, Tool } from '../../ui/controls'
import { errorText, record, records } from '../../shell/catalog'
import type { ShellProps } from '../../shell/desktop'
import { Pick } from '../controls'
import { display } from './copy'
import type { Slot, Roster } from './roster'

function Field(props: { label: string; children: JSX.Element }) {
  return (
    <View style={{ minWidth: 0, flex: 1, gap: 7 }}>
      <Label size={13} weight={500} ink="muted-foreground">
        {tr(props.label)}
      </Label>
      {props.children}
    </View>
  )
}
function Row(props: { children: JSX.Element }) {
  return (
    <View style={{ flexDirection: windowSize().width < 918 ? 'column' : 'row', gap: 12 }}>
      {props.children}
    </View>
  )
}
export function Entry(props: {
  id: string
  value: string
  placeholder?: string
  large?: boolean
  change: (next: string) => void
}) {
  return (
    <Input
      testID={props.id}
      value={props.value}
      placeholder={props.placeholder ? tr(props.placeholder) : undefined}
      multiline={props.large}
      onChange={(e) => props.change(e.value)}
      style={{
        flexGrow: 1,
        minWidth: 0,
        flexShrink: 1,
        height: props.large ? 80 : 31,
        borderWidth: 1,
        borderRadius: 7,
        paddingHorizontal: 10,
        paddingVertical: props.large ? 7 : 0,
        borderColor: token('border'),
        backgroundColor: token(props.large ? 'background' : 'muted'),
        fontFamily: Geist,
        fontSize: 14,
        lineHeight: 19,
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
  const harness = signal<PersonalHarnessId>(previous?.harness ?? 'claude')
  const config = previous?.launchConfig
  const model = signal(config?.model ?? '')
  const effort = signal(config?.effort ?? '')
  const args = signal(config?.extraArgs?.join(' ') ?? '')
  const scope = signal(original?.responsibilities ?? '')
  const loading = signal(false)
  const notice = signal('')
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
  const controller = new AbortController()
  cleanup(() => controller.abort())
  function select(next: string) {
    const agent = PERSONAL_FIRST_BATCH_HARNESSES.find((h) => h === next)
    if (!agent || agent === harness()) {
      return
    }
    harness.set(agent)
    model.set('')
    effort.set('')
    args.set('')
    notice.set('')
  }
  async function models() {
    const agent = harness()
    const tree = props.projectId
      ? app.catalog.worktrees().find((w) => w.repoId === props.projectId && !w.isArchived)
      : app.catalog.active()
    if (!tree) {
      notice.set(tr('Select a workspace first.'))
      return
    }
    loading.set(true)
    notice.set('')
    try {
      const data = await app.client.call(
        'preflight.agentModels',
        {
          agent: toOrcaAgentId(agent),
          worktreeId: tree.id,
          worktreeHostId: tree.hostId ?? 'local'
        },
        60000,
        controller.signal
      )
      if (controller.signal.aborted || harness() !== agent) {
        return
      }
      const choices = record(data)
        ? records(data.models).filter((item) => typeof item.id === 'string')
        : []
      if (!choices.length) {
        notice.set(tr('No models available'))
        return
      }
      await Menu.popup([
        { label: tr('Follow harness default model'), onSelect: () => model.set('') },
        ...choices.map((item) => ({
          label: String(item.label ?? item.id),
          checked: item.id === model(),
          onSelect: () => model.set(String(item.id))
        }))
      ])
    } catch (e) {
      notice.set(errorText(e))
    } finally {
      loading.set(false)
    }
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
            modelLabel: changedModel ? undefined : config?.modelLabel,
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
    <View style={{ gap: 13, paddingVertical: 13 }}>
      <Row>
        <Field label="Role name">
          <Entry id={`role-name-${key}`} value={name()} change={name.set} />
        </Field>
        <Field label="Harness">
          <Pick id={`role-harness-${key}`} choices={harnesses} value={harness()} change={select} />
        </Field>
      </Row>
      <Row>
        <Field label="Model (optional)">
          <View class="flex-row items-center" style={{ gap: 7 }}>
            <Entry
              id={`role-model-${key}`}
              placeholder="Follow harness default model"
              value={model()}
              change={model.set}
            />
            <Tool
              name="RefreshCw"
              label={tr('Refresh models')}
              testID={`role-models-${key}`}
              disabled={loading()}
              onPress={() => void models()}
            />
          </View>
        </Field>
        <Field label="Reasoning effort (optional)">
          <Entry
            id={`role-effort-${key}`}
            placeholder="Follow default effort"
            value={effort()}
            change={effort.set}
          />
        </Field>
      </Row>
      <If when={notice() || loading()}>
        <Label ink="muted-foreground" lines={5}>
          {notice() || tr('Checking models…')}
        </Label>
      </If>
      <Field label="Extra launch args (optional)">
        <Entry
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
          <Action label={tr('Cancel')} disabled={busy()} onPress={props.close} />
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
