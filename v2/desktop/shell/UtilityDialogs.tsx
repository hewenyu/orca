/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { tr } from '../i18n/language'
import { View, Scroll, windowSize, signal, cleanup, token } from 'nsh'
import { Action, Icon, Label, Row } from '../ui/controls'
import { Field, Frame, Footer, operation } from '../ui/dialog'
import { record, records, errorText } from './catalog'
import type { ShellProps, Surface } from './desktop'
import { newWorkspace } from './menus'

export function EditName(
  props: ShellProps & { value: Extract<Surface, { kind: 'title' | 'rename' }> }
) {
  const { value, app } = props
  const op = operation(app)
  const input = signal(value.kind === 'title' ? value.initial : value.tree.displayName)
  const submit = () =>
    op.run(() =>
      value.kind === 'title'
        ? value.save(input().trim())
        : app.editTree(value.tree, { displayName: input().trim() })
    )
  return (
    <Frame
      app={app}
      title={value.kind === 'title' ? value.title : tr('Rename workspace')}
      error={op.error()}
    >
      <Field testID="name" value={input} submit={submit} autoFocus />
      <Footer app={app} submit={submit} label={tr('Save')} />
    </Frame>
  )
}

export function Confirm(props: ShellProps & { value: Extract<Surface, { kind: 'confirm' }> }) {
  const { value, app } = props
  const op = operation(app)
  return (
    <Frame app={app} title={value.title} error={op.error()}>
      <Scroll testID="confirm-description" style={{ maxHeight: windowSize().height * 0.52 }}>
        <View selectable style={{ paddingRight: 10 }}>
          <Label lines={0}>{value.description}</Label>
        </View>
      </Scroll>
      <Footer
        app={app}
        danger={value.danger ?? true}
        submit={() => op.run(value.run)}
        label={value.action}
      />
    </Frame>
  )
}

function memory(bytes: unknown) {
  if (typeof bytes !== 'number') {
    return '—'
  }
  return bytes >= 1073741824
    ? `${(bytes / 1073741824).toFixed(1)} GB`
    : `${Math.round(bytes / 1048576)} MB`
}
export function Resources(props: ShellProps) {
  const app = props.app
  const info = signal<Record<string, unknown>>({})
  const error = signal('')
  let running = false
  const controller = new AbortController()
  async function update() {
    if (running) {
      return
    }
    running = true
    try {
      const result = await app.client.call('diagnostics.memory', {}, 15000, controller.signal)
      if (record(result) && !controller.signal.aborted) {
        info.set(result)
        error.set('')
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        error.set(errorText(e))
      }
    } finally {
      running = false
    }
  }
  void update()
  const timer = setInterval(() => void update(), 3000)
  cleanup(() => {
    clearInterval(timer)
    controller.abort()
  })
  return (
    <Frame app={app} title={tr('Resource usage')} error={error()}>
      <View class="flex-row items-center gap-2">
        <Icon name="Activity" />
        <Label grow weight={500}>
          {tr('Sunshine')}
        </Label>
        <Label ink="muted-foreground">{`PID ${app.pid}`}</Label>
      </View>
      <View class="flex-row gap-3">
        <View class="flex-1 bg-muted rounded-lg" style={{ padding: 12, gap: 6 }}>
          <Label size={12} ink="muted-foreground">
            {tr('Memory')}
          </Label>
          <Label size={18} weight={600}>
            {memory(info().totalMemory)}
          </Label>
        </View>
        <View class="flex-1 bg-muted rounded-lg" style={{ padding: 12, gap: 6 }}>
          <Label size={12} ink="muted-foreground">
            {tr('CPU')}
          </Label>
          <Label size={18} weight={600}>
            {typeof info().totalCpu === 'number' ? `${Number(info().totalCpu).toFixed(1)}%` : '—'}
          </Label>
        </View>
      </View>
      <Scroll style={{ maxHeight: 300, flexShrink: 1 }}>
        <Each of={records(info().worktrees)}>
          {(item) => (
            <View class="flex-row gap-2" style={{ height: 28 }}>
              <Label grow>
                {String(
                  app.catalog.worktrees().find((w) => w.id === item().worktreeId)?.displayName ??
                    item().displayName ??
                    item().worktreePath ??
                    tr('Floating workspace')
                )}
              </Label>
              <Label ink="muted-foreground">{memory(item().memory ?? item().totalMemory)}</Label>
            </View>
          )}
        </Each>
      </Scroll>
    </Frame>
  )
}
export function SecuritySurface(props: ShellProps) {
  const app = props.app
  const devices = signal<Record<string, unknown>[]>([])
  const error = signal('')
  void app.client
    .call('pairing.listDevices')
    .then((value) => {
      if (record(value)) {
        devices.set(records(value.devices))
      }
    })
    .catch((e) => error.set(errorText(e)))
  return (
    <Frame app={app} title={tr('Privacy & security')} error={error()}>
      <View class="flex-row items-center gap-2">
        <Icon ink="positive" name="ShieldCheck" size={18} />
        <Label weight={600}>{tr('Local desktop connection')}</Label>
      </View>
      <Label lines={3} ink="muted-foreground">
        {tr(
          'This window connects over 127.0.0.1. Keep your local profile private. Only pair devices you trust.'
        )}
      </Label>
      <Label weight={500}>{tr('Paired devices ({{count}})', { count: devices().length })}</Label>
      <Each of={devices()}>
        {(device) => (
          <View class="flex-row items-center gap-2">
            <Label grow>{String(device().label ?? device().name ?? device().deviceId)}</Label>
            <Action
              danger
              label={tr('Revoke…')}
              onPress={() => {
                const id = device().deviceId
                app.open({
                  kind: 'confirm',
                  title: tr('Revoke access?'),
                  description: tr('This device will need a new pairing to reconnect.'),
                  action: tr('Revoke'),
                  async run() {
                    const result = await app.client.call('pairing.revokeDevice', { deviceId: id })
                    if (!record(result) || result.status !== 'revoked') {
                      throw new Error(tr('Could not revoke the device. Refresh the device list.'))
                    }
                    app.toast(tr('Device access revoked.'))
                  }
                })
              }}
            />
          </View>
        )}
      </Each>
    </Frame>
  )
}
export function Floating(props: ShellProps) {
  const app = props.app
  const op = operation(app)
  function submit() {
    op.run(async () => {
      const enable = !app.floatingEnabled()
      await app.client.call('settings.update', { floatingTerminalEnabled: enable })
      app.floatingEnabled.set(enable)
      app.floating.set(enable)
      if (enable) {
        app.show('workspaces')
      }
    })
  }
  return (
    <Frame app={app} title={tr('Floating workspace')} error={op.error()}>
      <Label lines={4}>
        {tr(
          'Keep a terminal outside your projects. Switch between it and your active workspace from the status bar.'
        )}
      </Label>
      <Footer
        app={app}
        label={app.floatingEnabled() ? tr('Disable') : tr('Enable and open')}
        submit={submit}
      />
    </Frame>
  )
}
export function Onboarding(props: ShellProps) {
  const { app } = props
  const items = [
    {
      name: 'Add a project',
      done: app.catalog.projects().length > 1,
      run: () => app.open({ kind: 'add' })
    },
    {
      name: 'Create a workspace',
      done: app.catalog.worktrees().some((w) => !w.isMainWorktree),
      run: () => newWorkspace(app)
    },
    {
      name: 'Open a terminal',
      done: app.dock.layout()?.tabs.some((t) => t.kind === 'terminal'),
      run: () => {
        app.surface.set(null)
        app.run(app.dock.newTerminal())
      }
    },
    {
      name: 'Open a file',
      done: app.dock.layout()?.tabs.some((t) => t.kind === 'editor'),
      run: () => app.open({ kind: 'quick' })
    },
    {
      name: 'Try a split group',
      done: (app.dock.layout()?.groups.length ?? 0) > 1,
      run: () => {
        app.surface.set(null)
        app.run(app.dock.newTerminal(app.dock.group(), 'right'))
      }
    },
    { name: 'Review security', run: () => app.open({ kind: 'security' }) },
    {
      name: 'Choose a theme',
      run: () => {
        app.surface.set(null)
        app.show('settings')
      }
    }
  ]
  return (
    <Frame app={app} title={tr('Onboarding checklist')}>
      <View style={{ gap: 4, backgroundColor: token('panel') }}>
        <Each of={items}>
          {(item) => (
            <Row
              label={tr(item().name)}
              icon={item().done ? 'CircleCheck' : 'Circle'}
              onPress={item().run}
            />
          )}
        </Each>
      </View>
      <Action
        label={tr('Hide from sidebar')}
        onPress={() => {
          app.prefs.onboarding.set(false)
          app.surface.set(null)
        }}
      />
    </Frame>
  )
}
