/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, Scroll, windowSize, signal, cleanup, effect } from 'nsh'
import { Menu } from 'nsh/desktop'
import { Frame, operation } from '../ui/dialog'
import { SKILL_INSTALL_PROVIDERS } from '../../../src/shared/skills/installation/skill-install-providers'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { tr } from '../i18n/language'
import { Group, Line } from '../settings/controls'
import { Action, Badge, Label, Tool } from '../ui/controls'
import { install, planSkill, names, type InstallPlan, type Name } from './operations'

export function agentLabel(id: string) {
  return id === 'agent-skills'
    ? tr('Shared (.agents)')
    : (SKILL_INSTALL_PROVIDERS.find((p) => p.id === id)?.displayName ?? id)
}
function affected(op: InstallPlan['ops'][number]) {
  return [
    [tr(op.kind), op.path, op.linkTarget || op.restoreFrom?.path, op.reason]
      .filter(Boolean)
      .join(' · '),
    ...op.cleanup.map((c) => [tr(c.action), c.path].join(' · ')),
    ...(op.previous?.map((p) =>
      [tr(p.retain ? 'Keep' : p.forward ? 'Link' : 'Remove'), p.path].join(' · ')
    ) ?? [])
  ].join('\n')
}

export function bundleState(app: ShellProps['app'], name: Name, revision?: () => number) {
  const plan = signal<InstallPlan>()
  const issue = signal('')
  const note = signal('')
  const reload = signal(0)
  effect(() => {
    revision?.()
    reload()
    const ctrl = new AbortController()
    issue.set('')
    plan.set(undefined)
    void planSkill(app, name, ctrl.signal)
      .then((result) => {
        if (!ctrl.signal.aborted) {
          plan.set(result)
        }
      })
      .catch((cause) => {
        if (!ctrl.signal.aborted) {
          issue.set(errorText(cause))
        }
      })
    return () => ctrl.abort()
  })
  return { name, plan, issue, note, reload }
}

type BundleState = ReturnType<typeof bundleState>
type Props = ShellProps & { refresh?: () => void }
function Bundle(props: Props & { first: boolean; entry: BundleState }) {
  const { app } = props
  const { name, plan, issue, note, reload } = props.entry
  let closed = false
  cleanup(() => {
    closed = true
  })
  function review(current: InstallPlan) {
    app.open({
      kind: 'skill-install',
      plan: current,
      apply: async () => {
        if (closed || current !== plan() || !current.available) {
          throw new Error(tr('Settings changed. Cancel and try again.'))
        }
        try {
          const backups = await install(app, current)
          if (!closed) {
            note.set(
              [tr(current.action === 'Update' ? 'Updated' : 'Installed'), ...backups].join('\n')
            )
          }
        } finally {
          if (!closed) {
            if (props.refresh) {
              props.refresh()
            } else {
              reload.update((n) => n + 1)
            }
          }
        }
      }
    })
  }
  function menu(current: InstallPlan) {
    app.run(
      Menu.popup([
        { label: tr('View details'), onSelect: () => review(current) },
        { label: tr('Refresh'), onSelect: () => reload.update((n) => n + 1) }
      ])
    )
  }
  function summary() {
    const v = plan()
    if (!v) {
      return issue() ? '' : tr('Checking installed Sunshine skills…')
    }
    return [
      v.agents.map(agentLabel).join(', '),
      !v.available && !v.current ? tr('Needs attention') : ''
    ]
      .filter(Boolean)
      .join(' · ')
  }
  return (
    <View>
      <Line
        title={name}
        first={props.first}
        description={summary()}
        icon="BookOpen"
        id={`bundle-details-${name}`}
        onPress={
          plan()
            ? () => {
                const current = plan()
                if (current) {
                  review(current)
                }
              }
            : undefined
        }
        badges={
          <>
            <Badge muted label={tr('Bundled')} />
            <If when={plan()}>
              {(current) => (
                <Badge
                  filled
                  label={tr(
                    current().current
                      ? 'Installed'
                      : current().available
                        ? 'Available'
                        : 'Needs attention'
                  )}
                />
              )}
            </If>
          </>
        }
      >
        <View class="flex-row items-center" style={{ gap: 6 }}>
          <If when={plan()}>
            {(value) => (
              <View
                class="flex-row items-center"
                style={{ gap: 8 }}
                testID={value().current ? `current-${name}` : `plan-${name}`}
              >
                <Action
                  label={tr(value().available ? value().action : 'Details')}
                  testID={`review-${name}`}
                  onPress={() => review(value())}
                />
                <Tool
                  name="Ellipsis"
                  label={tr('More actions')}
                  testID={`bundled-menu-${name}`}
                  onPress={() => menu(value())}
                />
              </View>
            )}
          </If>
          <If when={!!issue()}>
            <Tool
              name="RefreshCw"
              label={tr('Retry')}
              onPress={() => {
                issue.set('')
                reload.update((n) => n + 1)
              }}
            />
          </If>
        </View>
      </Line>
      <If when={issue() || note()}>
        <View style={{ paddingBottom: 10 }}>
          <Label lines={0} ink={issue() ? 'destructive' : 'muted-foreground'}>
            {issue() || note()}
          </Label>
        </View>
      </If>
    </View>
  )
}
export function Installation(
  props: ShellProps & { plan: InstallPlan; apply: () => Promise<void> }
) {
  const { app, plan } = props
  const op = operation(app)
  const ready = () => plan.available && !op.error()
  return (
    <Frame app={app} width={672} title={plan.name}>
      <View class="flex-row items-center" style={{ gap: 8 }}>
        <Badge filled label={tr('Bundled')} />
        <Label weight={500} size={13}>
          {tr('Global')}
        </Label>
      </View>
      <If
        when={op.error()}
        else={
          <Scroll style={{ maxHeight: windowSize().height * 0.55, flexShrink: 1 }}>
            <View style={{ gap: 10 }}>
              <Each of={plan.ops}>
                {(item) => (
                  <Label
                    lines={0}
                    mono
                    size={12}
                    ink={item().kind === 'leave' ? 'destructive' : 'muted-foreground'}
                  >
                    {affected(item())}
                  </Label>
                )}
              </Each>
            </View>
          </Scroll>
        }
      >
        {(error) => (
          <Scroll style={{ maxHeight: windowSize().height * 0.55, flexShrink: 1 }}>
            <Label lines={0} ink="destructive">
              {error()}
            </Label>
          </Scroll>
        )}
      </If>
      <View class="flex-row" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <Action
          variant="ghost"
          label={tr(ready() ? 'Cancel' : 'Close')}
          disabled={app.busy()}
          onPress={() => app.surface.set(null)}
        />
        <If when={ready()}>
          <Action
            primary
            label={tr(plan.action)}
            testID={`install-${plan.name}`}
            busy={app.busy()}
            onPress={() => op.run(props.apply)}
          />
        </If>
      </View>
    </Frame>
  )
}
export function Bundled(
  props: Props &
    ({ orchestration: true; entries?: never } | { orchestration?: false; entries: BundleState[] })
) {
  const orchestration = props.orchestration ? [bundleState(props.app, names[1])] : []
  return (
    <Group title={props.orchestration ? tr('Orchestration skill') : tr('Sunshine skills')}>
      <Each of={props.entries ?? orchestration} key={(entry) => entry.name}>
        {(entry, index) => (
          <Bundle app={props.app} entry={entry()} first={index() === 0} refresh={props.refresh} />
        )}
      </Each>
    </Group>
  )
}
