import type { EphemeralVmRuntimeRecord } from '../../shared/remote-runtime/ephemeral-vm-store/ephemeral-vm-runtimes'
import { removeManagedOrcadEnvironment } from '../../shared/remote-runtime/host-store/runtime-environment-managed-orcad-store'
import {
  listEnvironments,
  removeEnvironment
} from '../../shared/remote-runtime/host-store/runtime-environment-store'
import { getOrcadSshDeployment } from '../../shared/remote-runtime/host-catalog/runtime-environments'

export async function releaseEphemeralVmRuntimeEnvironments(
  userDataPath: string,
  runtime: Pick<EphemeralVmRuntimeRecord, 'runtimeEnvironmentId' | 'sshTargetId'>,
  retireRemovedEnvironment: (environmentId: string) => void
): Promise<void> {
  const environments = (await listEnvironments(userDataPath)).filter(
    (entry) =>
      entry.id === runtime.runtimeEnvironmentId ||
      (runtime.sshTargetId !== undefined &&
        getOrcadSshDeployment(entry)?.sshTargetId === runtime.sshTargetId)
  )
  for (const environment of environments) {
    await (environment.orcadDeployment
      ? removeManagedOrcadEnvironment(userDataPath, environment.id)
      : removeEnvironment(userDataPath, environment.id))
    retireRemovedEnvironment(environment.id)
  }
}
