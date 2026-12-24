import type { BrowserTabInfo } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import type { RuntimeMobileSessionTabsSnapshot } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

type RuntimeMobileSessionSnapshotTab = RuntimeMobileSessionTabsSnapshot['tabs'][number]

export type ServerPopupBridgeLike = {
  tabList?: (worktreeId?: string) => { tabs: BrowserTabInfo[] }
  isListedServerPopupPage?: (browserPageId: string) => boolean
  hasListedServerPopupPages?: (worktreeId?: string) => boolean
}

export function isServerPopupSessionTab(_tab: RuntimeMobileSessionSnapshotTab): boolean {
  return false
}

export function hasServerPopupSessionTabs(): boolean {
  return false
}

export function selectServerBrowserTabs(): BrowserTabInfo[] {
  return []
}

export function resolveHeadlessBrowserActivationHydration(): false {
  return false
}

export function shouldPreserveServerBrowserSessionTab(input: {
  worktreeId?: string
  tab: RuntimeMobileSessionSnapshotTab
  hasOffscreenBackend: boolean
  isHeadlessPublicationBase: boolean
  isHeadlessOwnedBrowserTab: boolean
  getListedTabsByPageId: () => ReadonlyMap<string, unknown>
  bridge?: ServerPopupBridgeLike | null
}): boolean {
  if (!input.hasOffscreenBackend) {
    return false
  }
  return (
    input.isHeadlessPublicationBase ||
    (input.isHeadlessOwnedBrowserTab &&
      input.tab.type === 'browser' &&
      typeof input.tab.browserPageId === 'string' &&
      input.getListedTabsByPageId().has(input.tab.browserPageId))
  )
}

export function syncRuntimeBrowserTabsForWorktree(): void {}
