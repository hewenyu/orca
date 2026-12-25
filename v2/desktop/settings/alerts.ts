import type { RuntimeRpcClient } from '../runtime'
import { type Signal, Notifications, cleanup, signal, type NotificationPermission } from 'nsh'
import { currentWindow } from 'nsh/desktop'
import { isNotificationSourceEnabled } from '../../../src/shared/notifications/notification-source-gate'
import type { HostNotificationSettings } from '../../../src/shared/notifications/notification-settings-types'
import { record, records } from '../shell/records'
import type { preferences } from '../shell/preferences'
import type { hostSettings } from './host'
import { appBuild } from '../ui/build.generated'
import { tr } from '../i18n/language'

type Host = ReturnType<typeof hostSettings>
type EventData = Record<string, unknown>

export function channels(settings: Host): HostNotificationSettings {
  const stored = settings.value('hostNotifications')
  const data = record(stored) ? stored : {}
  return {
    enabled: data.enabled === true,
    agentTaskComplete: data.agentTaskComplete === true,
    agentNeedsInput: data.agentNeedsInput === true,
    terminalBell: data.terminalBell === true
  }
}

export function desktopAlerts(
  settings: Host,
  prefs: ReturnType<typeof preferences>,
  onOpen: (data: EventData) => void,
  fail: (cause: unknown) => void
) {
  const permission = signal<NotificationPermission>('unavailable')
  const retained = new Map<string, EventData>()
  const window = currentWindow()
  let closed = false
  async function refresh(ask = false) {
    const allowed = ask ? await Notifications.requestPermission() : await Notifications.permission()
    permission.set(allowed)
    return allowed
  }
  void refresh().catch(fail)
  const off = Notifications.on('press', ({ id }) => {
    const target = retained.get(id)
    if (target) {
      onOpen(target)
    }
  })
  cleanup(() => {
    closed = true
    off()
  })
  async function receive(event: EventData, viewing: boolean) {
    if (closed) {
      return
    }
    const id = String(
      event.notificationId ?? `${String(event.notificationEpoch)}:${String(event.notificationSeq)}`
    )
    if (event.type === 'dismiss') {
      if (retained.delete(id)) {
        await Notifications.close(id)
      }
      return
    }
    if (
      event.type !== 'notification' ||
      event.desktopAllowed === false ||
      permission() !== 'granted' ||
      !prefs.loaded() ||
      !prefs.device.flag('notifications') ||
      !isNotificationSourceEnabled(
        channels(settings),
        String(event.source),
        typeof event.agentState === 'string' ? event.agentState : undefined
      )
    ) {
      return
    }
    const state = window.state()
    if (
      prefs.device.flag('muteFocused') &&
      viewing &&
      state?.focused &&
      state.visible &&
      !state.minimized
    ) {
      return
    }
    const shown = await Notifications.show({
      id,
      title: typeof event.title === 'string' && event.title ? event.title : appBuild.name,
      body: typeof event.body === 'string' ? event.body : undefined,
      silent: prefs.device.flag('silent')
    })
    if (closed || !shown) {
      return
    }
    if (retained.size >= 200) {
      const oldest = retained.keys().next().value
      if (oldest) {
        retained.delete(oldest)
      }
    }
    retained.set(id, event)
  }
  async function test() {
    if ((await refresh(true)) !== 'granted') {
      throw new Error(tr('System notifications are unavailable.'))
    }
    const shown = await Notifications.show({
      id: 'desktop.test',
      title: appBuild.name,
      body: tr('Test notification'),
      silent: prefs.device.flag('silent')
    })
    if (!shown) {
      throw new Error(tr('The system could not display the notification.'))
    }
  }
  return { receive, test, permission, refresh }
}

export function alertFeed(
  client: RuntimeRpcClient,
  notifications: Signal<EventData[]>,
  receive: (event: EventData) => void,
  fail: (err: unknown) => void
) {
  let closed = false
  const run = (action: Promise<void>) => void action.catch(fail)
  const stopNotifications = client.subscribe(
    'notifications.subscribe',
    {},
    (event) => {
      if (record(event) && event.type === 'ready') {
        run(
          client
            .call('notifications.getMissedSince', { lastSeenSeq: 0, epoch: event.epoch })
            .then((result) => {
              if (!closed && record(result)) {
                notifications.update((values) => {
                  const seen = new Set(values.map((v) => v.notificationSeq))
                  const history = records(result.notifications)
                    .toReversed()
                    .filter((item) => !seen.has(item.notificationSeq))
                  return [...values, ...history].slice(0, 100)
                })
              }
            })
        )
      } else if (record(event) && event.type !== 'end') {
        receive(event)
        notifications.update((values) => [event, ...values].slice(0, 100))
      }
    },
    fail
  )

  return () => {
    closed = true
    return stopNotifications()
  }
}
