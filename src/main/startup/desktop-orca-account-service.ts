import { OrcaAccountService } from '../orca-profiles/orca-account-service'
import { refreshSharedBotHosts } from './cloud-startup/cloud-lifecycle'
import { mainProcessState as state } from './main-process-state'
import { redeclarePairedDesktopAccounts } from '../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { broadcastOrcaProfileAuthStatusChanged } from '../ipc/profiles/orca-profile-auth-status-broadcast'
import { scheduleTeamPolicyRefresh } from '../orca-profiles/cloud-auth/team-policy-refresh'
import { demandBotSubsystemsIfSignedIn } from '../core-desktop/bot-subsystems-demand'

export function createDesktopOrcaAccountService(
  openBrowser: (url: string) => Promise<void>
): OrcaAccountService {
  const account = new OrcaAccountService({
    openBrowser,
    hooks: {
      onAuthMutation: () => {
        state.core.relayHost?.accountChanged()
        demandBotSubsystemsIfSignedIn()
        refreshSharedBotHosts()
        redeclarePairedDesktopAccounts()
        broadcastOrcaProfileAuthStatusChanged()
      },
      onSignedIn: () => {},
      onBeforeSignOut: () => {
        state.core.relayHost?.signOutStarted()
        refreshSharedBotHosts()
      },
      onAfterSignOut: () => {
        refreshSharedBotHosts()
        redeclarePairedDesktopAccounts()
        broadcastOrcaProfileAuthStatusChanged()
      }
    }
  })
  state.core.stopTeamPolicyRefresh?.()
  state.core.stopTeamPolicyRefresh = scheduleTeamPolicyRefresh(account)
  return account
}
