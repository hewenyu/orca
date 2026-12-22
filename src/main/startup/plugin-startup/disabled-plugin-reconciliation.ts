import type { DesktopCore } from '../../core-desktop/desktop-core'
import {
  setPluginInstallServicesForRpc,
  setPluginServiceForRpc,
  setPluginViewForRpc
} from '../../runtime/rpc/methods/plugins/plugin-rpc-slots'

export async function disposeAbortedPluginInitialization(core: DesktopCore): Promise<void> {
  setPluginServiceForRpc(null)
  setPluginInstallServicesForRpc(null)
  setPluginViewForRpc(null)
  core.stopTeamPluginPolicy?.()
  core.stopTeamPluginPolicy = null
  core.pluginKillListService?.dispose()
  core.pluginKillListService = null
  core.pluginInstallStatsService = null
  core.pluginMarketplaceService = null
  core.pluginMarketplaceInstaller = null
  core.ensurePluginMarketplaceServices = null
  core.pluginAutoUpdater?.dispose()
  core.pluginAutoUpdater = null
  core.pluginUpdateReviewNotices = null
  const service = core.pluginService
  core.pluginService = null
  await service?.dispose()
}

/**
 * Synchronously pauses any plugin-created automations left active after an interrupted disable or
 * profile restore, and returns a promise tracking disk persistence for shutdown draining.
 */
export function reconcileDisabledPluginAutomations(core: DesktopCore): Promise<void> | null {
  const runtime = core.runtime
  if (!runtime) {
    return null
  }
  const ended = runtime
    .listAutomationsForScope({})
    .automations.filter(
      (automation) =>
        automation.createdBy?.kind === 'plugin' && automation.createdBy.endedAt === undefined
    )
  if (ended.length === 0) {
    return null
  }
  const endedAt = Date.now()
  return runtime
    .updateAutomations(
      ended.map((automation) => ({
        id: automation.id,
        updates: {
          enabled: false,
          ...(automation.createdBy ? { createdBy: { ...automation.createdBy, endedAt } } : {})
        }
      }))
    )
    .catch((error: unknown) => ended.map(({ id }) => ({ id, error })))
    .then((results) => {
      for (const result of results) {
        if ('error' in result) {
          console.warn(`[plugins] could not pause automation ${result.id}: ${String(result.error)}`)
        }
      }
    })
}
