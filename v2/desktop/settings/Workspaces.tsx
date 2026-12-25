/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { signal, View } from 'nsh'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { record } from '../shell/records'
import { Action } from '../ui/controls'
import { cleanupLabel } from './cleanup-labels'
import { workspaceCleanup, type Rule } from './cleanup'
import { Group, Title, Line, LinkRow, Pick, Toggle, LocalToggle } from './controls'

const options: { name: Rule; title: string; note: string }[] = [
  {
    name: 'merged',
    title: 'Delete merged workspaces',
    note: 'All changes are in a merged pull request or reached the base branch via squash or rebase.'
  },
  {
    name: 'unchanged',
    title: 'Delete unchanged workspaces',
    note: 'No edits or commits ahead of the base branch. Includes fast-forwards without a PR.'
  },
  { name: 'inactive', title: 'Delete inactive workspaces', note: 'No recent activity.' },
  {
    name: 'orchestrationWorkers',
    title: 'Orchestration worker workspaces',
    note: 'Merged branches are deleted with their workspace. Unmerged branches are kept.'
  }
]
function activity(row: Record<string, unknown>) {
  const counts = record(row.counts) ? row.counts : {}
  return `${new Date(Number(row.startedAt)).toLocaleString()} · ${cleanupLabel(String(row.trigger))} · ${tr('Deleted')} ${String(counts.removed ?? 0)} · ${tr('Kept')} ${String(counts.kept ?? 0)}`
}
function Review(props: ShellProps & { plan: ReturnType<typeof workspaceCleanup> }) {
  const { app, plan } = props
  const limit = signal(20)
  const rows = () => plan.preview()?.rows ?? []
  return (
    <Group title="Preview matches">
      <Each of={rows().slice(0, limit())} key={(r) => r.id}>
        {(row, index) => (
          <Toggle
            first={index() === 0}
            title={row().label}
            description={`${row().path}\n${cleanupLabel(row().action)} · ${cleanupLabel(row().cause)}`}
            id={`cleanup-row-${index()}`}
            checked={plan.changes().has(row().id)}
            disabled={row().action !== 'delete'}
            onChange={(on) => plan.select(row().id, on)}
          />
        )}
      </Each>
      <If when={rows().length > limit()}>
        <Action label={tr('Show more')} onPress={() => limit.update((n) => n + 40)} />
      </If>
      <Line title={tr('{{count}} workspaces', { count: rows().length })}>
        <View class="flex-row items-center" style={{ gap: 6 }}>
          <Action variant="ghost" label={tr('Close')} onPress={() => plan.preview.set(undefined)} />
          <Action
            testID="cleanup-delete-selected"
            danger
            label={tr('Delete selected')}
            disabled={!plan.changes().size || app.busy()}
            onPress={plan.remove}
          />
        </View>
      </Line>
    </Group>
  )
}
type Plan = Pick<
  ReturnType<typeof workspaceCleanup>,
  'rules' | 'disabled' | 'toggle' | 'days' | 'protect'
>
export function RuleOptions(props: { plan: Plan }) {
  const { plan } = props
  function threshold(key: Rule) {
    return key === 'inactive' || key === 'unchanged' ? plan.rules()[key].afterDays : 0
  }
  return (
    <Each of={options} key={(r) => r.name}>
      {(row) => (
        <>
          <Toggle
            title={row().title}
            description={row().note}
            id={`cleanup-${row().name}`}
            checked={plan.rules()[row().name].enabled}
            disabled={plan.disabled()}
            onChange={(on) => plan.toggle(row().name, on)}
          />
          <If when={threshold(row().name) > 0 && plan.rules()[row().name].enabled}>
            <Line title="After">
              <Pick
                id={`cleanup-days-${row().name}`}
                value={String(threshold(row().name))}
                disabled={plan.disabled()}
                choices={[...new Set([1, 3, 7, 14, 30, 60, 90, 180, 365, threshold(row().name)])]
                  .sort((a, b) => a - b)
                  .map((n) => ({
                    value: String(n),
                    label: tr('{{count}} days', { count: n })
                  }))}
                change={(val) => {
                  const key = row().name
                  if (key === 'inactive' || key === 'unchanged') {
                    plan.days(key, Number(val))
                  }
                }}
              />
            </Line>
          </If>
        </>
      )}
    </Each>
  )
}
export function Protection(props: { plan: Plan }) {
  const { plan } = props
  return (
    <Group title="Protection">
      <Line
        first
        title="Always kept"
        description="Pinned workspaces, running agents or terminals, unsaved editor changes, uncommitted changes, and unpushed commits."
      />
      <Toggle
        id="cleanup-ignored"
        title="Keep workspaces with ignored files"
        description="Doesn’t protect node_modules or build output. Deleted .env and local config files can’t be recovered."
        checked={plan.rules().keepWhen === 'any-local-files'}
        disabled={plan.disabled()}
        onChange={plan.protect}
      />
    </Group>
  )
}
export function Workspaces(props: ShellProps) {
  const { app } = props
  const plan = workspaceCleanup(app)
  return (
    <>
      <Title title="Workspaces & input" />
      <Group
        title="Workspace Cleanup"
        note="Sunshine rechecks for unsaved work before removing workspaces."
      >
        <LinkRow
          first
          id="settings-cleanup"
          title="Delete workspaces you pick"
          description="See every workspace and choose which to delete."
          icon="Folder"
          summary={tr('Review workspaces')}
          onPress={() => app.open({ kind: 'cleanup' })}
        />
        <Line
          title="Automatic cleanup"
          description={plan.enabled() ? `${tr('Next run')} · ${plan.nextRun()}` : 'Off'}
        >
          <If when={plan.enabled()}>
            <Action
              label={tr('Run rules now')}
              testID="cleanup-run"
              disabled={plan.disabled()}
              onPress={plan.runNow}
            />
          </If>
          <Action
            label={tr(plan.busy() ? 'Loading…' : 'Preview matches')}
            testID="cleanup-preview"
            disabled={plan.disabled()}
            onPress={() => app.run(plan.inspect())}
          />
        </Line>
        <RuleOptions plan={plan} />
      </Group>
      <If when={plan.preview()}>
        <Review app={app} plan={plan} />
      </If>
      <Protection plan={plan} />
      <If when={plan.history().length > 0}>
        <Group title="Activity">
          <Each of={plan.history()}>
            {(row, index) => <Line title="" label={activity(row())} first={index() === 0} />}
          </Each>
        </Group>
      </If>
      <Group title="Input & editing">
        <LinkRow
          id="settings-floating"
          first
          title="Floating workspace"
          icon="SquareTerminal"
          summary={tr(app.floatingEnabled() ? 'On' : 'Off')}
          onPress={() => app.open({ kind: 'floating' })}
        />
        <LocalToggle
          app={app}
          name="showPinnedWorktreesInGroups"
          title="Show pinned workspaces in groups"
        />

        <LinkRow
          id="input-editor"
          title="Editor and diffs"
          icon="CodeXml"
          onPress={() => app.route.go('general')}
        />
      </Group>
    </>
  )
}
