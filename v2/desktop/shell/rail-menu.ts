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
export const railItems: RailItem[] = ['workspaces', 'activity', 'skills', 'mobile', 'settings']

export function railMenu(app: Desktop): MenuItem[] {
  const prefs = app.prefs
  return [
    ...railItems.map((item) => ({ label: railNames[item], onSelect: () => app.show(item) })),
    { type: 'separator' },
    {
      label: 'Customize rail',
      submenu: railItems.map((item) => ({
        label: railNames[item],
        checked: prefs.pins().includes(item),
        onSelect: () =>
          prefs.pins.update((ids) =>
            ids.includes(item) ? ids.filter((id) => id !== item) : [...ids, item]
          )
      }))
    },
    {
      label: prefs.rail() ? 'Hide rail' : 'Keep rail open',
      onSelect: () => prefs.rail.update((v) => !v)
    }
  ]
}
