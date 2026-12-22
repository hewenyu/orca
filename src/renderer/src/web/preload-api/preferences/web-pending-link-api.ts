import { noopUnsubscribe } from '../web-storage'

/** The web client has no OS shell delivering yueban:// links, so none is ever pending. */
export const WEB_PENDING_LINK_API = {
  onOpenPluginInstallLink: () => noopUnsubscribe,
  consumePendingPluginInstallLink: () => Promise.resolve(null)
}
