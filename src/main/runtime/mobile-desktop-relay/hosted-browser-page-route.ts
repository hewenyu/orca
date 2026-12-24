import type { RpcRequest } from '../rpc/core'

export function localHostedBrowserPageRequest(
  _request: RpcRequest,
  _environmentId: string,
  _hostsBrowserPage: (environmentId: string, browserPageId: string) => boolean
): RpcRequest | null {
  return null
}

// The WSL host's record of a page: which tabs exist, which is shown, and their profiles. Only the
// host can change or answer these, and it relays to this machine's render itself. Every other page
// call acts on the render (stream, input, navigation, sound, site display, dialogs, ...), which
// only this machine has, so it is served here as it is for a phone.
const PAGE_RECORD_METHODS: ReadonlySet<string> = new Set([
  'browser.tabCreate',
  'browser.tabClose',
  'browser.tabShow',
  'browser.tabSwitch',
  'browser.tabCurrent',
  'browser.tabList',
  'browser.tabAnnotations',
  'browser.tabSetProfile',
  'browser.tabProfileClone',
  'browser.tabProfileShow',
  // Settles the host's own record of a page waiting to initialize.
  'browser.clientPage.initializationAction'
])

/** Whether a paired desktop's call to a page this machine renders for its WSL host is served here. */
export function isRenderedBrowserPageMethod(method: string): boolean {
  return !PAGE_RECORD_METHODS.has(method)
}
