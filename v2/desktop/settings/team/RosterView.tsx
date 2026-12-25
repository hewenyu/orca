/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, signal, token, windowSize } from 'nsh'
import {
  PERSONAL_HARNESS_CATALOG,
  toOrcaAgentId
} from '../../../../src/shared/personal/harness-catalog'
import { tr } from '../../i18n/language'
import type { ShellProps } from '../../shell/desktop'
import { Action, Badge, Label, Icon, Tool } from '../../ui/controls'
import { AgentMark } from '../../ui/AgentMark'
import { Group } from '../controls'
import { Fields } from './Fields'
import { effortLabel } from './catalog'
import { display } from './copy'
import type { Roster, Slot } from './roster'

type Props = ShellProps & { team: Roster; projectId?: string; readonly?: boolean }
function Card(props: Props & { slot: Slot; first?: boolean }) {
  const { app, team } = props
  const leader = () => props.slot.role === 'leader'
  const editing = signal(false)
  const reset = signal(0)
  function close() {
    editing.set(false)
    reset.update((v) => v + 1)
  }
  const detail = () => display(props.slot)
  const compact = () => windowSize().width < 1020
  const edit = () => !props.readonly && (leader() || editing())
  return (
    <View style={{ borderColor: token('border'), borderTopWidth: props.first ? 0 : 1 }}>
      <View
        style={{
          minHeight: 44,
          paddingVertical: 10,
          gap: 7,
          alignItems: compact() ? 'stretch' : 'center',
          flexDirection: compact() ? 'column' : 'row'
        }}
      >
        <View style={{ minWidth: 0, flex: compact() ? undefined : 1, gap: 5 }}>
          <View class="flex-row items-center" style={{ gap: 7, flexWrap: 'wrap' }}>
            <If
              when={leader()}
              else={<AgentMark agent={toOrcaAgentId(props.slot.harness)} size={16} />}
            >
              <Icon name="Crown" size={17} ink="foreground" />
            </If>
            <Label weight={600} size={14} lines={2}>
              {detail().name}
            </Label>
            <Badge filled label={PERSONAL_HARNESS_CATALOG[props.slot.harness].displayName} />
            <Badge
              muted
              label={
                props.slot.launchConfig?.modelLabel ??
                props.slot.launchConfig?.model ??
                tr('Follow default model')
              }
            />
            <If when={props.slot.launchConfig?.effort}>
              {(value) => <Badge muted label={effortLabel(value())} />}
            </If>
          </View>
          <If when={!edit() && detail().responsibilities}>
            <Label size={12.5} ink="muted-foreground" lines={2}>
              {detail().responsibilities}
            </Label>
          </If>
        </View>
        <If when={leader()}>
          <Badge label={tr('Layer 1 Entry')} />
        </If>
        <If when={!props.readonly && !leader()}>
          <View class="flex-row items-center" style={{ gap: 4, flexWrap: 'wrap' }}>
            <Action
              testID={`promote-${props.slot.id}`}
              disabled={team.saving()}
              icon="Crown"
              label={tr('Set as Leader')}
              onPress={() => team.promote(props.slot)}
            />
            <Action
              testID={`edit-${props.slot.id}`}
              variant="ghost"
              trailing={edit() ? 'ChevronUp' : 'ChevronDown'}
              label={tr(edit() ? 'Close' : 'Edit')}
              onPress={() => editing.update((v) => !v)}
            />
            <Tool
              label={tr('Remove')}
              name="Trash2"
              size={14}
              disabled={team.saving()}
              testID={`remove-${props.slot.id}`}
              onPress={() => team.remove(props.slot)}
            />
          </View>
        </If>
      </View>
      <If when={edit()}>
        <View style={{ height: 1, backgroundColor: token('border') }} />
        <Each of={[reset()]} key={(n) => n}>
          {() => (
            <Fields
              app={app}
              team={team}
              projectId={props.projectId}
              slot={props.slot}
              close={close}
            />
          )}
        </Each>
      </If>
    </View>
  )
}

export function RosterView(props: Props) {
  const { team, app } = props
  const adding = signal(false)
  return (
    <View style={{ gap: 24 }}>
      <View style={{ gap: 6 }}>
        <Label size={15} weight={600}>
          {tr('Leader (Single)')}
        </Label>
        <Label size={13} ink="muted-foreground" lines={5}>
          {tr(
            'Each team has exactly one Leader. Opening a project defaults to the Leader as the entry point and automatically provides the full roster of frontline worker responsibilities for dispatching.'
          )}
        </Label>
        <Group>
          <Each of={team.slots().filter((s) => s.role === 'leader')} key={(s) => s.id}>
            {(slot) => (
              <Card
                first
                app={app}
                team={team}
                slot={slot()}
                projectId={props.projectId}
                readonly={props.readonly}
              />
            )}
          </Each>
        </Group>
      </View>
      <View style={{ gap: 6 }}>
        <Label size={15} weight={600} lines={3}>
          {tr('Frontline Workers (Multiple Allowed)')}
        </Label>
        <View class="flex-row items-center" style={{ gap: 12 }}>
          <Label grow size={12.5} ink="muted-foreground" lines={6}>
            {tr(
              'Dispatched by the Leader based on responsibilities. Clicking "Set as Leader" swaps this worker with the current Leader.'
            )}
          </Label>
          <Badge
            muted
            label={tr('{{count}} frontline workers', { count: team.workers().length })}
          />
        </View>
        <Group>
          <Each of={team.workers()} key={(s) => s.id}>
            {(slot, i) => (
              <Card
                app={app}
                first={i() === 0}
                team={team}
                slot={slot()}
                projectId={props.projectId}
                readonly={props.readonly}
              />
            )}
          </Each>
          <If when={!props.readonly}>
            <If
              when={adding()}
              else={
                <View
                  class="flex-row items-center"
                  style={{
                    gap: 12,
                    paddingVertical: 12,
                    borderColor: token('border'),
                    borderTopWidth: 1
                  }}
                >
                  <Label grow ink="muted-foreground" size={12.5} lines={4}>
                    {tr(
                      'Add as many frontline workers as needed; the Leader dispatches tasks based on their responsibilities.'
                    )}
                  </Label>
                  <Action
                    testID={props.projectId ? 'project-add-worker' : 'global-add-worker'}
                    label={tr('Add Frontline Worker')}
                    disabled={team.slots().length >= 64}
                    onPress={() => adding.set(true)}
                  />
                </View>
              }
            >
              <Fields
                app={app}
                team={team}
                projectId={props.projectId}
                close={() => adding.set(false)}
              />
            </If>
          </If>
        </Group>
      </View>
    </View>
  )
}
