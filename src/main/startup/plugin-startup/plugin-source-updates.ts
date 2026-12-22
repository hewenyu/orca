import { BrowserWindow } from 'electron'
import { PluginInstallStatsService } from '../../plugins/catalog/plugin-install-stats-service'
import type { DesktopCore } from '../../core-desktop/desktop-core'
import type { Store } from '../../persistence/loading-store/store'
import type { PluginService } from '../../plugins/plugin-service'
import type { PluginKillListService } from '../../plugins/catalog/plugin-kill-list-service'
import { getUserPluginsDir, type DiscoveredPlugin } from '../../plugins/discovery/plugin-discovery'
import { readPluginLockfile } from '../../plugins/installation/plugin-install-lockfile-store'
import { isPluginSystemEffectivelyEnabled } from './idle-plugin-inventory'

async function hasExternalPlugins(
  inventory: readonly DiscoveredPlugin[],
  userDataPath: string
): Promise<boolean> {
  if (inventory.length === 0) {
    return false
  }
  const lock = await readPluginLockfile(getUserPluginsDir(userDataPath), { persistRecovery: false })
  return inventory.some((plugin) => {
    if (plugin.isDev || 'error' in plugin) {
      return true
    }
    const entry = lock.plugins[plugin.pluginKey]
    return entry?.source.kind !== 'bundled' || entry.contentHash !== plugin.contentHash
  })
}

/** Bundled themes need no catalog requests. Keep revocation checks for user-installed plugins. */
export function createPluginSourceUpdates(input: {
  core: DesktopCore
  store: Store
  userDataPath: string
  safetyList: PluginKillListService
  packaged: boolean
  onError: (error: unknown) => void
}) {
  const { core, store, safetyList, packaged } = input
  let external = false
  let checking = false
  const startSafetyChecks = () => {
    if (
      !packaged ||
      checking ||
      core.pluginKillListService !== safetyList ||
      !isPluginSystemEffectivelyEnabled(store.getSettings())
    ) {
      return
    }
    checking = true
    void safetyList.refresh().catch(input.onError)
    safetyList.syncPeriodicRefresh(true)
  }

  return {
    hasExternalPlugins: () => external,
    startSafetyChecks,
    stopSafetyChecks() {
      checking = false
      safetyList.syncPeriodicRefresh(false)
    },
    watch(service: PluginService, onChange: (active: boolean, initial: boolean) => void) {
      let initial = true
      let stopped = false
      const unsubscribe = service.onDiscoveryCompleted((scan) => {
        // An unreadable lock file must never suppress safety checks on an installed plugin.
        const result = scan.enabled
          ? hasExternalPlugins(service.getDiscovered(), input.userDataPath).catch(() => true)
          : Promise.resolve(false)
        void result.then((active) => {
          if (
            stopped ||
            core.pluginService !== service ||
            service.getCurrentDiscovery()?.scanId !== scan.scanId
          ) {
            return
          }
          const changed = active !== external
          external = active
          if (active) {
            startSafetyChecks()
          }
          if (changed) {
            onChange(active, initial)
          }
          initial = false
        })
      })
      return () => {
        stopped = true
        unsubscribe()
      }
    }
  }
}

/** Only the marketplace (or an explicit development opt-in) needs install counts. */
export function installPluginStats(
  core: DesktopCore,
  store: Store,
  pluginsDataDir: string,
  packaged: boolean
): () => void {
  const installStatsService = new PluginInstallStatsService({
    pluginsDataDir,
    // Why packaged only (like the safety list): dev and e2e runs must not reach the network unasked.
    isFetchAllowed: () =>
      isPluginSystemEffectivelyEnabled(store.getSettings()) &&
      ((packaged && Boolean(core.pluginMarketplaceService)) ||
        process.env.ORCA_PLUGIN_INSTALL_STATS === '1')
  })
  core.pluginInstallStatsService = installStatsService
  const unsubscribeInstallStats = installStatsService.onChanged(() => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('plugins:installCountsChanged')
      }
    }
  })
  return () => {
    unsubscribeInstallStats()
    if (core.pluginInstallStatsService === installStatsService) {
      core.pluginInstallStatsService = null
    }
  }
}
