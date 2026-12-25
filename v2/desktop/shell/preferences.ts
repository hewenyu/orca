import { Storage, signal, batch, effect, cleanup, setColorScheme } from 'nsh'
import { Application } from 'nsh/desktop'
import { deviceOptions, reduceEffects, uiFamily, uiScale } from '../settings/device'
import { readSelection, type Selection } from '../panes/selection'
import { urls } from '../i18n/catalogs'
import { followLanguage, isLanguage, type Language } from '../i18n/language'
import { record } from './catalog'

export type Panel = 'files' | 'agents' | 'source' | 'checks' | 'vault' | 'folders' | 'ports'
export type RailItem = 'workspaces' | 'activity' | 'skills' | 'mobile' | 'settings'
export type Mode = 'light' | 'dark' | 'system'
export type GroupOrder = 'project' | 'status' | 'flat'
export function preferences() {
  const error = signal<unknown>()
  const fail = (reason: unknown) => error.set(reason)
  const key = 'desktop.view.v1'
  const loaded = signal(false)
  const device = deviceOptions()
  effect(() => {
    reduceEffects.set(device.flag('reduceVisualEffects'))
    uiScale.set(device.size('zoom') / 100)
    const font = device.choice('uiFont')
    uiFamily.set(font === 'Geist' ? '' : font === 'System' ? 'system-ui' : font.toLowerCase())
  })
  const selection = signal<Selection>({})
  const left = signal(true)
  const right = signal(true)
  const rail = signal(true)
  const leftWidth = signal(320)
  const rightWidth = signal(350)
  const panel = signal<Panel>('files')
  const pins = signal<RailItem[]>(['workspaces', 'activity'])
  const appearance = signal<Mode>('system')
  const language = signal<Language>('system')
  followLanguage(urls, language, loaded, fail)
  const onboarding = signal(true)
  const order = signal<GroupOrder>('project')
  const collapsed = signal<string[]>([])
  let dead = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = ''
  let saved = ''
  let write = Promise.resolve()
  function save() {
    clearTimeout(timer)
    if (!pending || pending === saved) {
      return write
    }
    const data = pending
    saved = data
    write = write
      .then(() => Storage.setItem(key, data))
      .catch((error) => {
        if (saved === data) {
          saved = ''
        }
        fail(error)
      })
    return write
  }
  cleanup(Application.on('quit', save))
  effect(() => setColorScheme(appearance()))
  effect(() => {
    if (!loaded()) {
      return
    }
    pending = JSON.stringify({
      selection: selection(),
      left: left(),
      right: right(),
      rail: rail(),
      leftWidth: leftWidth(),
      rightWidth: rightWidth(),
      panel: panel(),
      pins: pins(),
      appearance: appearance(),
      language: language(),
      device: device.values(),
      onboarding: onboarding(),
      order: order(),
      collapsed: collapsed()
    })
    clearTimeout(timer)
    timer = setTimeout(save, 180)
  })
  void Storage.getItem(key)
    .then((source) => {
      if (!source || dead) {
        return
      }
      const data: unknown = JSON.parse(source)
      if (!record(data)) {
        return
      }
      saved = source
      batch(() => {
        selection.set(readSelection(data.selection))
        device.hydrate(data.device)
        left.set(data.left !== false)
        right.set(data.right !== false)
        rail.set(data.rail !== false)
        onboarding.set(data.onboarding !== false)
        if (typeof data.leftWidth === 'number') {
          leftWidth.set(Math.min(680, Math.max(220, data.leftWidth)))
        }
        if (typeof data.rightWidth === 'number') {
          rightWidth.set(Math.min(680, Math.max(250, data.rightWidth)))
        }
        if (isLanguage(data.language)) {
          language.set(data.language)
        }
        if (data.appearance === 'light' || data.appearance === 'dark') {
          appearance.set(data.appearance)
        }
        if (data.order === 'flat' || data.order === 'status') {
          order.set(data.order)
        }
        if (
          data.panel === 'agents' ||
          data.panel === 'source' ||
          data.panel === 'checks' ||
          data.panel === 'vault' ||
          data.panel === 'folders' ||
          data.panel === 'ports'
        ) {
          panel.set(data.panel)
        }
        if (Array.isArray(data.collapsed)) {
          collapsed.set(data.collapsed.filter((id) => typeof id === 'string'))
        }
        if (Array.isArray(data.pins)) {
          pins.set(
            data.pins.filter(
              (item) =>
                item === 'workspaces' ||
                item === 'activity' ||
                item === 'skills' ||
                item === 'mobile' ||
                item === 'settings'
            )
          )
        }
      })
    })
    .catch(fail)
    .finally(() => {
      if (!dead) {
        loaded.set(true)
      }
    })
  cleanup(() => {
    dead = true
    void save()
  })
  return {
    selection,
    error,
    device,
    left,
    right,
    rail,
    leftWidth,
    rightWidth,
    panel,
    pins,
    appearance,
    language,
    onboarding,
    order,
    collapsed,
    loaded
  }
}
