/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { age, tr } from '../../i18n/language'
import { View, token, signal, type JSX } from 'nsh'
import { Button, Popover } from 'nsh/base'
import {
  workerDockClearable,
  workerDockNeedsAttention,
  type WorkerDockEntry
} from '../../../../src/shared/orchestration/dock/worker-dock'
import { AgentMark } from '../../ui/AgentMark'
import { Label, Icon, Tool, type Glyph } from '../../ui/controls'
import { canStop } from './controller'

const states: Record<WorkerDockEntry['state'], string> = {
  waiting: 'Waiting on coordinator',
  coordinator: 'Waiting on coordinator',
  starting: 'Starting',
  running: 'Running',
  idle: 'Idle',
  saving: 'Saving result…',
  failed: 'Failed',
  unexpected: 'Stopped unexpectedly',
  stopping: 'Stopping…',
  unavailable: 'Status unavailable',
  'needs-you': 'Waiting on you'
}
function mark(kind: string): Glyph {
  if (kind === 'command') {
    return 'SquareTerminal'
  }
  if (kind === 'agent') {
    return 'Users'
  }
  if (kind === 'workflow') {
    return 'Workflow'
  }
  return 'Sparkles'
}
function Dot(props: { attention: boolean }) {
  return (
    <View
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: token(props.attention ? 'destructive' : 'notice')
      }}
    />
  )
}
export function WorkerChip(props: {
  label: string
  attention: boolean
  expanded: boolean
  change: (open: boolean) => void
  children: JSX.Element
}) {
  return (
    <Popover
      open={props.expanded}
      onOpenChange={(event) => props.change(event.open)}
      placement="top"
      align="center"
      offset={8}
      margin={5}
      trigger={
        <View
          testID="worker-chip"
          class="flex-row items-center justify-center"
          style={{
            borderWidth: 1,
            borderColor: token('border'),
            borderRadius: 14,
            minHeight: 26,
            gap: 9,
            paddingHorizontal: 12,
            maxWidth: 275,
            backgroundColor: token(props.expanded ? 'muted' : 'popover'),
            boxShadow: '0 1px 3px #00000018'
          }}
        >
          <If when={props.attention}>
            <Dot attention />
          </If>
          <Label size={12}>{props.label}</Label>
          <Icon name={props.expanded ? 'ChevronDown' : 'ChevronUp'} size={11} />
        </View>
      }
      popupClass="bg-popover"
      popupStyle={{
        width: 296,
        borderWidth: 1,
        borderColor: token('border'),
        borderRadius: 14,
        padding: 8,
        boxShadow: '0 8px 26px #00000028'
      }}
    >
      {props.children}
    </Popover>
  )
}
export function TaskRow(props: {
  title: string
  summary?: string
  time?: number | null
  kind: string
  agent?: string | null
  now: number
  attention?: boolean
  testID?: string
  disabled?: boolean
  open: () => void
  stop?: () => void
  clear?: () => void
}) {
  const hover = signal(false)
  const action = () => props.stop || props.clear
  return (
    <View
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      class="flex-row items-center"
      style={{
        borderRadius: 8,
        gap: 5,
        paddingHorizontal: 6,
        backgroundColor: hover() ? token('hover') : 'transparent'
      }}
    >
      <Button
        testID={props.testID}
        class="flex-1 flex-row"
        style={{ gap: 9, paddingVertical: 7, minHeight: 32 }}
        accessibilityLabel={props.title}
        disabled={props.disabled}
        onPress={props.open}
      >
        <View style={{ paddingTop: 2, width: 15 }}>
          <AgentMark agent={props.agent} fallback={mark(props.kind)} />
          <View
            class="absolute"
            style={{
              right: -3,
              top: 11,
              borderWidth: 1,
              borderRadius: 6,
              borderColor: token('popover')
            }}
          >
            <Dot attention={!!props.attention} />
          </View>
        </View>
        <View class="flex-1 min-w-0" style={{ gap: 2 }}>
          <Label weight={500}>{props.title}</Label>
          <If when={props.summary}>
            <Label size={11} ink="muted-foreground">
              {props.summary}
            </Label>
          </If>
        </View>
      </Button>
      <If
        when={action() && (hover() || !props.time)}
        else={
          <If when={props.time}>
            {(stamp) => (
              <Label size={11} ink="muted-foreground">
                {age(stamp(), props.now)}
              </Label>
            )}
          </If>
        }
      >
        <Tool
          name={props.stop ? 'Square' : 'X'}
          label={props.stop ? tr('Stop') : tr('Clear failure')}
          testID={props.stop ? 'worker-stop' : 'worker-clear'}
          size={12}
          side={24}
          ink="destructive"
          disabled={props.disabled}
          onPress={() => action()?.()}
        />
      </If>
    </View>
  )
}

export function WorkerRow(props: {
  row: WorkerDockEntry
  question?: string
  disabled: boolean
  now: number
  open: (row: WorkerDockEntry) => void
  stop: (row: WorkerDockEntry) => void
  clear: (row: WorkerDockEntry) => void
}) {
  const row = () => props.row
  const sub = () => (row().state === 'running' ? row().progressNote : tr(states[row().state]))
  return (
    <TaskRow
      testID={`worker-row-${row().dispatchId}`}
      kind={row().kind}
      agent={row().agent}
      title={props.question || row().title || row().name}
      summary={sub()}
      time={row().changedAt ?? row().startedAt}
      now={props.now}
      attention={workerDockNeedsAttention(row().state)}
      disabled={props.disabled}
      open={() => props.open(row())}
      stop={canStop(row()) ? () => props.stop(row()) : undefined}
      clear={workerDockClearable(row()) ? () => props.clear(row()) : undefined}
    />
  )
}
