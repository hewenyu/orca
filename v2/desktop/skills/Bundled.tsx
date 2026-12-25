/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, token, signal, cleanup, effect } from 'nsh'
import { SKILL_INSTALL_PROVIDERS } from '../../../src/shared/skills/installation/skill-install-providers'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { tr } from '../i18n/language'
import { Group, Line } from '../settings/controls'
import { Action, Icon, Label, Tool } from '../ui/controls'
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

type Props = ShellProps & { refresh?: () => void; revision?: number }
function Bundle(props: Props & { first: boolean; name: Name }) {
  const { app, name } = props
  const plan = signal<InstallPlan>()
  const details = signal(false)
  const saving = signal(false)
  const issue = signal('')
  const note = signal('')
  const reload = signal(0)
  let closed = false
  cleanup(() => {
    closed = true
  })
  effect(() => {
    void props.revision
    reload()
    const ctrl = new AbortController()
    details.set(false)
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
  async function apply() {
    const current = plan()
    if (!details() || saving() || !current?.available) {
      return
    }
    saving.set(true)
    issue.set('')
    note.set('')
    try {
      const backups = await install(app, current)
      if (!closed) {
        note.set([tr(current.action === 'Update' ? 'Updated' : 'Installed'), ...backups].join('\n'))
      }
    } catch (cause) {
      if (closed) {
        app.fail(cause)
      } else {
        issue.set(errorText(cause))
      }
    } finally {
      if (!closed) {
        saving.set(false)
        if (props.refresh) {
          props.refresh()
        } else {
          reload.update((n) => n + 1)
        }
      }
    }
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
      <Line title={name} first={props.first} description={summary()} icon="BookOpen">
        <View class="flex-row items-center" style={{ gap: 6 }}>
          <If when={plan()}>
            {(value) => (
              <View
                class="flex-row items-center"
                style={{ gap: 8 }}
                testID={value().current ? `current-${name}` : `plan-${name}`}
              >
                <If when={value().current}>
                  <Icon name="Check" />
                  <Label ink="muted-foreground">{tr('Up to date')}</Label>
                </If>
                <Action
                  label={tr(details() ? 'Cancel' : value().available ? value().action : 'Details')}
                  testID={`review-${name}`}
                  disabled={saving()}
                  onPress={() => details.update((v) => !v)}
                />
              </View>
            )}
          </If>
          <If when={!!issue()}>
            <Tool
              name="RefreshCw"
              label={tr('Retry')}
              disabled={saving()}
              onPress={() => {
                issue.set('')
                reload.update((n) => n + 1)
              }}
            />
          </If>
        </View>
      </Line>
      <If when={details() ? plan() : undefined}>
        {(value) => (
          <View
            style={{
              gap: 10,
              padding: 14,
              borderRadius: 10,
              marginBottom: 14,
              backgroundColor: token('panel')
            }}
          >
            <Label weight={600}>{tr('Global')}</Label>
            <Each of={value().ops}>
              {(op) => (
                <Label
                  lines={300}
                  size={12}
                  ink={op().kind === 'leave' ? 'destructive' : 'muted-foreground'}
                >
                  {affected(op())}
                </Label>
              )}
            </Each>
            <If when={value().available}>
              <View class="flex-row" style={{ justifyContent: 'flex-end' }}>
                <Action
                  primary
                  label={tr(saving() ? 'Installing…' : value().action)}
                  testID={`install-${name}`}
                  disabled={saving()}
                  onPress={() => void apply()}
                />
              </View>
            </If>
          </View>
        )}
      </If>
      <If when={issue() || note()}>
        <View style={{ paddingBottom: 10 }}>
          <Label lines={300} ink={issue() ? 'destructive' : 'muted-foreground'}>
            {issue() || note()}
          </Label>
        </View>
      </If>
    </View>
  )
}
export function Bundled(props: Props & { orchestration?: boolean }) {
  return (
    <Group title={props.orchestration ? tr('Orchestration skill') : tr('Sunshine skills')}>
      <Each of={props.orchestration ? names.slice(1) : [...names]} key={(name) => name}>
        {(name, index) => (
          <Bundle
            app={props.app}
            name={name()}
            first={index() === 0}
            refresh={props.refresh}
            revision={props.revision}
          />
        )}
      </Each>
    </Group>
  )
}
