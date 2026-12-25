import { tr } from '../i18n/language'
import type { Desktop } from './desktop'
import type { RailItem } from './preferences'
import type { MenuItem } from 'nsh/desktop'
export const railNames: Record<RailItem, string> = {
  workspaces: 'Workspaces',
  activity: 'Activity',
  skills: 'Skills',
  mobile: 'Mobile',
  settings: 'Settings'
}
const items: RailItem[] = ['workspaces', 'activity', 'skills', 'mobile', 'settings']

export function railItems(app: Desktop) {
  return items.filter(
    (item) => item !== 'activity' || (app.prefs.rail() && app.prefs.device.flag('activityCenter'))
  )
}

export function railMenu(app: Desktop): MenuItem[] {
  const prefs = app.prefs
  return [
    ...railItems(app).map((item) => ({
      label: tr(railNames[item]),
      onSelect: () => app.show(item)
    })),
    { type: 'separator' },
    {
      label: tr('Customize rail'),
      submenu: railItems(app).map((item) => ({
        label: tr(railNames[item]),
        checked: prefs.pins().includes(item),
        onSelect: () =>
          prefs.pins.update((ids) =>
            ids.includes(item) ? ids.filter((id) => id !== item) : [...ids, item]
          )
      }))
    },
    {
      label: prefs.rail() ? tr('Hide rail') : tr('Keep rail open'),
      onSelect: () => prefs.rail.update((v) => !v)
    }
  ]
}
