import { isConsentDesktop } from './agent-cli-consent-desktop'
import { SHARE_SCOPED } from '../../../../../shared/bots/bot-share-rpc-methods'
import { defineMethod, type RpcContext } from '../../core'
import { getRemoteServerUpdaterSnapshot } from '../../../hosts/management/remote-server-updater'
import { getPublishedHostDescriptor } from '../../../hosts/platform-probe/host-descriptor'
import { StatusGetParams } from '../../../../../shared/rpc-contract/host-management/status-params'
import { readHostMachineWithin } from '../../../hosts/platform-probe/runtime-host-machine'
import { MACHINE_NAME_PUBLISH_WAIT_MS } from '../../../hosts/platform-probe/runtime-machine-name'
import { ensureBundledMobileWebBundleCheckedAsync } from '../mobile-delivery/bundled-mobile-web-bundle'
import { warmGitBashAvailabilityWithin } from '../../../../pty/shell-startup/git-bash'
import { sessionTabsHideAllAgentSessions } from '../session-tabs/session-tab-agent-status-projection'

export function receiptStatus(context: RpcContext) {
  const token = isConsentDesktop(context) && context.runtime.agentCliAutoUpdate().loaded?.token()
  return token ? { agentCliReceiptToken: token } : {}
}

export const STATUS_METHODS = [
  defineMethod({
    name: 'status.get',
    permission: 'workspace',
    share: SHARE_SCOPED,
    params: StatusGetParams,
    handler: async (params, context) => {
      const { runtime, pairedDeviceId, clientKind, clientCapabilities } = context
      if (params.probe === true) {
        return { runtimeId: runtime.getRuntimeId(), graphStatus: runtime.getGraphStatus() }
      }
      const [, hostMachine] = await Promise.all([
        runtime.machineNameReady(),
        readHostMachineWithin(MACHINE_NAME_PUBLISH_WAIT_MS),
        ensureBundledMobileWebBundleCheckedAsync(),
        warmGitBashAvailabilityWithin(MACHINE_NAME_PUBLISH_WAIT_MS)
      ])
      const snapshot = await getRemoteServerUpdaterSnapshot(runtime.getRuntimeId())
      const hostDescriptor = getPublishedHostDescriptor(runtime.getRuntimeId())
      return {
        ...runtime.getStatus(),
        ...(context.caller?.kind === 'desktop' && context.callerScope?.kind === 'owner'
          ? { pid: process.pid }
          : {}),
        ...receiptStatus(context),
        ...(hostDescriptor ? { hostDescriptor } : {}),
        ...(hostMachine ? { hostMachine } : {}),
        ...(pairedDeviceId ? { pairedDeviceId } : {}),
        ...(sessionTabsHideAllAgentSessions(clientKind, clientCapabilities)
          ? { agentSessionsHidden: true }
          : {}),
        appVersion: snapshot.appVersion,
        remoteUpdateSupport: snapshot.support
      }
    }
  })
]
