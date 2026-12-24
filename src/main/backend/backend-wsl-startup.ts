import type { ProfileStateWslStartup } from '../orcad/profile-state/orcad-profile-state-startup'
import type { BackendBootstrap } from '../../shared/backend/backend-service-contract'

export async function configureBackendWslHostsGate(
  _config: Pick<BackendBootstrap, 'wslHostsGate' | 'paths' | 'build' | 'isPackaged'>
): Promise<void> {}

export function createBackendWslStartup(
  _userDataPath: string,
  _progress: (stage: string) => void
): ProfileStateWslStartup {
  return {
    async beforeDriveAnswers() {},
    async beforeStore() {},
    async afterDrives() {}
  }
}
