import { listEnvironments } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { emptyWslMoveBrowserCookieCopyCounts } from '../../../../shared/wsl-move/wsl-move-browser-cookie-copy'
import type { WslMoveBrowserCookieCopyDependencies } from '../desktop-state/wsl-move-browser-cookie-copy'
import type { Store } from '../../loading-store/store'
import { ensureWslMoveStartupRegistered } from './wsl-move-registration'

export function productionWslMoveBrowserCookieCopyDependencies(
  userDataPath: string
): WslMoveBrowserCookieCopyDependencies {
  return {
    userDataPath,
    sessionsReady: () => false,
    orcaProfileId: () => null,
    listEnvironments: async () => await listEnvironments(userDataPath),
    listBrowserProfiles: () => [],
    resolveHostStorage: () => ({ kind: 'unstable', reason: 'destination-environment-missing' }),
    bindHostPartition: () => '',
    copyCookies: async () => emptyWslMoveBrowserCookieCopyCounts(),
    flushCookies: async () => {}
  }
}

export function ensureWslMoveStartupRegisteredInMain(userDataPath: string, store: Store): void {
  ensureWslMoveStartupRegistered(
    userDataPath,
    store,
    productionWslMoveBrowserCookieCopyDependencies(userDataPath)
  )
}
