import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import {
  orcaCloudAccountDisabledMessage,
  PERSONAL_PHASE1_SURFACES
} from '../../../shared/personal/phase1-surface-policy'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { withSkillIpcRegistrar } from './skill-ipc-main-window'

const SKILLS_IPC_CHANNELS = [
  'skills:discover',
  'skills:bundledPlan',
  'skills:bundledExecute',
  'skills:bundledAutoUpdate'
] as const

const SKILL_CLOUD_IPC_CHANNELS = [
  'skills:prepareShare',
  'skills:publishShare',
  'skills:cancelShare',
  'skills:releaseShare',
  'skills:resolveShare',
  'skills:installShare',
  'skills:installBundleShare',
  'skills:installPackageVersion',
  'skills:installBundlePackageVersion',
  'skills:cancelInstall',
  'skills:getPackage',
  'skills:listOwnedShares',
  'skills:revokeShare',
  'skills:deletePackage',
  'skills:listWslDistros',
  'skills:previewInstall',
  'skills:previewBundleInstall',
  'skills:removeInstall',
  'skills:listManagedInstalls'
] as const

const SKILL_DELETE_IPC_CHANNELS = ['skills:previewDelete', 'skills:delete'] as const

export function registerLazySkillsHandlers(store: Store, runtime?: OrcaRuntimeService): void {
  const channels = runtime ? SKILLS_IPC_CHANNELS : (['skills:discover'] as const)
  registerLazyIpcHandleGroup(channels, async (ipc) => {
    const { registerSkillsHandlers } = await import('./skills')
    withSkillIpcRegistrar(ipc, () => registerSkillsHandlers(store, runtime))
  })
  if (runtime) {
    if (!PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
      const unsupportedChannels = new Set<string>([
        'skills:previewInstall',
        'skills:previewBundleInstall',
        'skills:removeInstall',
        'skills:listManagedInstalls'
      ])
      registerLazyIpcHandleGroup(SKILL_CLOUD_IPC_CHANNELS, async (ipc) => {
        for (const channel of SKILL_CLOUD_IPC_CHANNELS) {
          ipc.handle(channel, () => {
            if (channel === 'skills:prepareShare') {
              throw new Error(orcaCloudAccountDisabledMessage())
            }
            if (channel === 'skills:cancelShare' || channel === 'skills:releaseShare') {
              return undefined
            }
            if (channel === 'skills:cancelInstall') {
              return { cancelled: false }
            }
            if (channel === 'skills:listWslDistros') {
              return []
            }
            if (unsupportedChannels.has(channel)) {
              return { status: 'unsupported' as const, message: orcaCloudAccountDisabledMessage() }
            }
            return {
              status: 'unconfigured' as const,
              message: orcaCloudAccountDisabledMessage()
            }
          })
        }
      })
      return
    }
    registerLazyIpcHandleGroup(SKILL_CLOUD_IPC_CHANNELS, async (ipc) => {
      const [{ createSkillDiscovery }, { registerSkillCloudIpcHandlers }] = await Promise.all([
        import('./skills'),
        import('./skill-cloud-ipc-handlers')
      ])
      const { discoverForUserAct } = createSkillDiscovery(store, runtime)
      withSkillIpcRegistrar(ipc, () => registerSkillCloudIpcHandlers(runtime, discoverForUserAct))
    })
  }
}

export function registerLazySkillDeleteIpcHandlers(
  store: Store,
  runtime?: OrcaRuntimeService
): void {
  registerLazyIpcHandleGroup(SKILL_DELETE_IPC_CHANNELS, async (ipc) => {
    const { registerSkillDeleteIpcHandlers } = await import('../skill-delete/handlers')
    withSkillIpcRegistrar(ipc, () => registerSkillDeleteIpcHandlers(store, runtime))
  })
}
