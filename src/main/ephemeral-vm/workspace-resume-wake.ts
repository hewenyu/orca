import { app } from 'electron'
import { findWorkspaceEphemeralVmRuntime } from '../../shared/remote-runtime/ephemeral-vm-store/ephemeral-vm-workspace-runtime'
import { getRuntimeOwnedSshTargetId } from '../ipc/runtime-environments/disabled-ssh-stub'
import {
  isSshUserDisconnected,
  sshUserDisconnectCount
} from '../ipc/runtime-environments/disabled-ssh-stub'
import type { VmWakeRequest } from '../runtime/workspaces/sleep/workspace-sleep-platform'

/** The wake request for a workspace's VM, taken when the wake is accepted. */
export function acceptEphemeralVmWorkspaceWake(workspaceId: string): VmWakeRequest {
  const runtime = findWorkspaceEphemeralVmRuntime(app.getPath('userData'), workspaceId)
  if (!runtime) {
    return { sshHeld: false, sshUserDisconnects: 0 }
  }
  const targetId = getRuntimeOwnedSshTargetId(runtime.id)
  return {
    sshHeld: isSshUserDisconnected(targetId),
    sshUserDisconnects: sshUserDisconnectCount(targetId)
  }
}
