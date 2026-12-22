import type { PersistedUIState } from '../orca-profiles/persisted-ui-state-types'
import type { StatusBarItem } from '../ui-chrome/ui-chrome-types'

export const DEFAULT_STATUS_BAR_ITEMS: StatusBarItem[] = ['resource-usage', 'ports', 'git-blame']

/** One-time additions for profiles saved before the item joined the default list. */
const DEFAULT_ON_STATUS_BAR_ITEMS = [
  ['_portsStatusBarDefaultAdded', 'ports'],
  ['_gitBlameStatusBarDefaultAdded', 'git-blame']
] as const satisfies readonly (readonly [keyof PersistedUIState, StatusBarItem])[]

type DefaultOnStatusBarFlag = (typeof DEFAULT_ON_STATUS_BAR_ITEMS)[number][0]

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: one entry per flag.
export const DEFAULT_ON_STATUS_BAR_FLAGS = Object.fromEntries(
  DEFAULT_ON_STATUS_BAR_ITEMS.map(([flag]) => [flag, true])
) as Readonly<Record<DefaultOnStatusBarFlag, true>>

export function isStatusBarItem(value: unknown): value is StatusBarItem {
  return DEFAULT_STATUS_BAR_ITEMS.some((item) => item === value)
}

export function migrateStatusBarItems(items: readonly string[] | undefined): StatusBarItem[] {
  const source = Array.isArray(items) ? items : DEFAULT_STATUS_BAR_ITEMS
  const out: StatusBarItem[] = []
  for (const id of source) {
    const mapped = id === 'memory' || id === 'sessions' ? 'resource-usage' : id
    if (isStatusBarItem(mapped) && !out.includes(mapped)) {
      out.push(mapped)
    }
  }
  return out
}

/** Adds each default-on item once; a recorded flag keeps a later removal by the user. */
export function applyDefaultOnStatusBarItems(
  ui: Partial<Pick<PersistedUIState, 'statusBarItems' | DefaultOnStatusBarFlag>> | undefined
): {
  items: StatusBarItem[]
  flags: Readonly<Record<DefaultOnStatusBarFlag, true>>
  needsSave: boolean
} {
  let items = migrateStatusBarItems(ui?.statusBarItems)
  const saved = ui?.statusBarItems
  let needsSave =
    saved !== undefined &&
    (!Array.isArray(saved) ||
      saved.length !== items.length ||
      items.some((item, index) => item !== saved[index]))
  for (const [flag, item] of DEFAULT_ON_STATUS_BAR_ITEMS) {
    if (ui?.[flag] === true) {
      continue
    }
    needsSave = true
    if (!items.includes(item)) {
      items = [...items, item]
    }
  }
  return { items, flags: DEFAULT_ON_STATUS_BAR_FLAGS, needsSave }
}
