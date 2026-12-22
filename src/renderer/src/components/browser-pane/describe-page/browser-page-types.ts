import type { BrowserContextMenuRequestedEvent } from '../../../../../shared/browser/guest-lifecycle/browser-guest-events'
import type { BrowserPage as BrowserPageState } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import type { BrowserPageLoadingOwner } from '@/lib/browser/browser-page-loading-ownership'

export type BrowserTabPageState = Partial<
  Pick<
    BrowserPageState,
    'title' | 'loading' | 'faviconUrl' | 'canGoBack' | 'canGoForward' | 'loadError'
  >
>

export type BrowserPageStateWriter = (
  pageId: string,
  updates: BrowserTabPageState,
  loadingOwner?: BrowserPageLoadingOwner
) => void

export type BrowserPageUrlSetter = (
  tabId: string,
  url: string,
  options?: { preserveLoadError?: boolean }
) => void

/** 'owned-target' panes answer only chords from their own overlay; '-focused' marks the one in the focused split. */
export type BrowserChromeShortcutScope =
  | 'focused'
  | 'inactive'
  | 'owned-target'
  | 'owned-target-focused'

export type BrowserPageContextMenuState = Pick<
  BrowserContextMenuRequestedEvent,
  'linkUrl' | 'pageUrl' | 'selectionText' | 'editable' | 'image' | 'extensionMenu'
> & {
  x: number
  y: number
  /** Where the click landed in the guest's own viewport, for inspect and copy-image. */
  pagePoint: { x: number; y: number }
}

export type BrowserPageRecoveryNavigationValidation = {
  committed: boolean
  started: boolean
  targetUrl: string
}

export type BrowserPageNavigateEvent = {
  url?: string
  isMainFrame?: boolean
}

export type BrowserPageFailLoadEvent = {
  errorCode?: number
  errorDescription?: string
  validatedURL?: string
  isMainFrame?: boolean
}
