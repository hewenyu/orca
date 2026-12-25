/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { tr } from '../i18n/language'
import { Scroll, Text, View, computed, effect, signal, token } from 'nsh'
import { Geist, Icon, Label, Row, Tool } from '../ui/controls'
import type { ShellProps } from './desktop'
import { label, record, records } from './catalog'
import { railNames } from './menus'

function Activity(props: ShellProps) {
  const app = props.app
  const items = computed(() => {
    const live = [
      ...app.attention(),
      ...app
        .sessions()
        .filter((row) => row.state === 'done' && Number(row.receivedAt) > app.readAt())
    ]
    const hidden = new Set<unknown>()
    const rows = [...live]
    for (const event of app.notifications()) {
      if (event.type === 'dismiss') {
        hidden.add(event.notificationId)
      } else if (
        event.type === 'notification' &&
        !hidden.has(event.notificationId) &&
        Number(event.emittedAt ?? Infinity) > app.readAt() &&
        !live.some((row) => row.paneKey && row.paneKey === event.paneKey)
      ) {
        if (event.notificationId) {
          hidden.add(event.notificationId)
        }
        rows.push(event)
      }
    }
    return rows
  })
  function read() {
    app.readAt.set(Date.now())
    app.notifications.set([])
    for (const workspace of app.catalog.worktrees()) {
      if (workspace.isUnread && !workspace.isArchived) {
        app.run(app.editTree(workspace, { isUnread: false, acknowledgeAttention: true }))
      }
    }
  }
  return (
    <View class="flex-1" testID="activity">
      <View class="flex-row items-center" style={{ height: 32, paddingLeft: 8 }}>
        <Label weight={600} ink="subtle" grow>
          {tr('Activity')}
        </Label>
        <Tool
          name="CheckCheck"
          label={tr('Mark all as read')}
          onPress={read}
          disabled={!items().length && !app.catalog.worktrees().some((w) => w.isUnread)}
        />
      </View>
      <If
        when={items().length}
        else={
          <View class="items-center" style={{ paddingTop: 46, paddingHorizontal: 22, gap: 7 }}>
            <Icon name="CheckCheck" size={20} />
            <Label weight={500}>{tr('You’re all caught up')}</Label>
            <Text
              style={{
                fontFamily: Geist,
                fontSize: 12,
                lineHeight: 19,
                color: token('muted-foreground'),
                textAlign: 'center'
              }}
            >
              {tr(
                'Agents waiting on you, bots with tasks for you and finished work show up here. Running agents stay on their workspace cards.'
              )}
            </Text>
          </View>
        }
      >
        <Scroll class="flex-1">
          <Each of={items()}>
            {(event) => {
              const tree = () =>
                app.catalog.worktrees().find((w) => w.id === event().worktreeId && !w.isArchived)
              const open = () => {
                const id = tree()?.id
                if (!id) {
                  return
                }
                app.select(id)
                const tabId = event().tabId
                if (typeof tabId === 'string') {
                  const group = app.dock.layout()?.groups.find((g) => g.tabIds.includes(tabId))
                  if (group) {
                    app.dock.focus(group.id, tabId)
                  }
                }
              }
              return (
                <View style={{ paddingVertical: 6 }}>
                  <Row
                    icon={event().state === 'done' ? 'CircleCheck' : 'Bell'}
                    label={String(event().title ?? event().agentType ?? 'Agent')}
                    shortcut={String(event().state ?? '')}
                    onPress={open}
                    disabled={!tree()}
                  />
                  <View style={{ paddingHorizontal: 9, gap: 3 }}>
                    <Label lines={3} size={12}>
                      {String(event().body ?? event().prompt ?? '')}
                    </Label>
                    <If when={tree()}>
                      {(w) => (
                        <Label size={11} ink="muted-foreground">
                          {label(w())}
                        </Label>
                      )}
                    </If>
                  </View>
                </View>
              )
            }}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}

function Mobile(props: ShellProps) {
  const app = props.app
  const devices = signal<Record<string, unknown>[]>([])
  effect(() => {
    if (app.surface()) {
      return
    }
    const controller = new AbortController()
    void app.client
      .call('pairing.listDevices', {}, 15000, controller.signal)
      .then((value) => {
        if (record(value) && !controller.signal.aborted) {
          devices.set(records(value.devices).filter((d) => d.scope === 'mobile'))
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          app.fail(error)
        }
      })
    return () => controller.abort()
  })
  return (
    <View class="flex-1" testID="mobile">
      <View style={{ gap: 8, padding: 8 }}>
        <Label weight={600} ink="subtle">
          {tr('Mobile')}
        </Label>
        <Label weight={500}>{tr('Paired devices ({{count}})', { count: devices().length })}</Label>
        <Label size={12} lines={6} ink="muted-foreground">
          {tr(
            'To connect a phone, run sunshine-headless-daemon --lan on a trusted network. Paired devices use end-to-end encryption.'
          )}
        </Label>
      </View>
      <Scroll class="flex-1">
        <Each of={devices()}>
          {(device) => (
            <Row
              icon="Smartphone"
              label={String(device().label ?? device().name ?? device().deviceId)}
              onPress={() => app.open({ kind: 'security' })}
            />
          )}
        </Each>
        <Row
          icon="Smartphone"
          label={tr('Pair a phone')}
          testID="mobile-settings"
          onPress={() => app.showSettings('mobile')}
        />
        <Row
          icon="ShieldCheck"
          label={tr('Manage access…')}
          onPress={() => app.open({ kind: 'security' })}
        />
      </Scroll>
    </View>
  )
}

export function Section(props: ShellProps) {
  const app = props.app
  return (
    <View
      class="flex-1 min-w-0"
      style={{ paddingTop: 8, paddingHorizontal: 8 }}
      accessibilityLabel={tr(railNames[app.section()])}
    >
      <If when={app.section() === 'activity'}>
        <Activity app={app} />
      </If>
      <If when={app.section() === 'mobile'}>
        <Mobile app={app} />
      </If>
    </View>
  )
}
