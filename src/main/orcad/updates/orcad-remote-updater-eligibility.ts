import type { OrcadShutdownTrigger } from '../host-lifecycle/orcad-lifecycle'
import { setRemoteServerUpdaterUnavailable } from '../../runtime/hosts/management/remote-server-updater'

export async function configureOrcadRemoteUpdaterForLaunch(
  launch: {
    platform: NodeJS.Platform
    arch: string
    supervisorOwned: boolean
    supervised?: boolean
    managed: boolean
  },
  _options: {
    userDataPath: string
    installRoot: string
    getShutdownTrigger: () => OrcadShutdownTrigger | null
  }
): Promise<boolean> {
  if (!launch.managed) {
    setRemoteServerUpdaterUnavailable('manual-service-update-required')
  }
  return false
}
