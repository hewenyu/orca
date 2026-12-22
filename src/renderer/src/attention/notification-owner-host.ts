import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import {
  notificationWorkspaceExecutionHostForOwner,
  type NotificationWorkspaceOwner
} from '../../../shared/notifications/notification-source'

export function executionHostIdForNotificationOwner(
  owner: NotificationWorkspaceOwner | null | undefined
): ExecutionHostId | undefined {
  const physical = notificationWorkspaceExecutionHostForOwner(owner ?? null)
  if (physical) {
    return physical
  }
  return owner?.runtimeEnvironmentId
    ? toRuntimeExecutionHostId(owner.runtimeEnvironmentId)
    : undefined
}
