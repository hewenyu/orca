import type { Automation } from '../../../../shared/automations/automation-definition'
import {
  listOrcadMigrationCutoverChainForTarget,
  listOrcadMigrationSourceCutovers,
  writeOrcadMigrationSourceCutover
} from '../cutover-journals/orcad-migration-cutover-journal'
import { isRetainedOrcadMigrationSourceCutover } from '../../../../shared/orcad-migration/orcad-migration-source-cutover'

export type EnableServerAutomation = (automation: Automation) => Promise<boolean>

export async function enableMovedOrcadAutomations(
  userDataPath: string,
  migrationId: string,
  enable: EnableServerAutomation
): Promise<number> {
  const cutover = listOrcadMigrationSourceCutovers(userDataPath).find(
    (entry) => entry.migrationId === migrationId
  )
  const ids = cutover?.automationsToEnableOnServer
  if (!cutover || !isRetainedOrcadMigrationSourceCutover(cutover) || !ids?.length) {
    return 0
  }
  const moved = new Map(
    cutover.manifest.payload.dormantState?.automations?.map((entry) => [entry.id, entry])
  )
  const unreachable: string[] = []
  let leftDisabled = 0
  for (const id of ids) {
    const automation = moved.get(id)
    if (!automation) {
      continue
    }
    try {
      if (!(await enable(automation))) {
        leftDisabled += 1
      }
    } catch {
      unreachable.push(id)
    }
  }
  const current = listOrcadMigrationSourceCutovers(userDataPath).find(
    (entry) => entry.migrationId === migrationId
  )
  if (current) {
    writeOrcadMigrationSourceCutover(userDataPath, {
      ...current,
      automationsToEnableOnServer: unreachable
    })
  }
  return leftDisabled
}

export async function enableMovedOrcadAutomationsForTarget(
  userDataPath: string,
  sshTargetId: string,
  enable: EnableServerAutomation
): Promise<number> {
  let leftDisabled = 0
  for (const cutover of listOrcadMigrationCutoverChainForTarget(userDataPath, sshTargetId)) {
    leftDisabled += await enableMovedOrcadAutomations(userDataPath, cutover.migrationId, enable)
  }
  return leftDisabled
}

export async function enableRemoteOrcadAutomation(
  _pairingCode: string,
  _automation: Automation,
  _options?: unknown
): Promise<boolean> {
  return false
}
