import { join } from 'node:path'
import { prepareOrcadSecretStore } from '../host-runtime/orcad-host-adapters'

export async function initializeLocalSecretStore(userDataPath: string): Promise<void> {
  const { reportSecretProtectionGap } = await import('../../host/secret-protection-report')
  // Keep project secrets scoped to this installation and leave existing CLI credentials alone.
  await prepareOrcadSecretStore(join(userDataPath, 'secrets'), userDataPath)
  reportSecretProtectionGap({ dataFile: join(userDataPath, 'orca-data.json') })
}
