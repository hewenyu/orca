import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'
import { OrcaAccountService } from '../orca-profiles/orca-account-service'
import { flushUnsavedCloudSessions } from '../orca-profiles/cloud-session/profile-cloud-session-owner'
import { installOrcaServerSignIn, OrcaServerSignIn } from '../orca-profiles/orca-server-sign-in'
import type { OrcadRelay } from './orcad-relay'
import type { BackendServiceCleanup } from '../backend/service-composition'
import { orcadServedProfileId } from './orcad-served-profile'
import type * as OrcadConnector from './orcad-connector'
import { scheduleTeamPolicyRefresh } from '../orca-profiles/cloud-auth/team-policy-refresh'

export async function installOrcadRelayAndAccount(
  runtime: Parameters<typeof installOrcadOrcaAccount>[0],
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): Promise<OrcadRelay> {
  const { createOrcadRelay } = await import('./orcad-relay')
  const relay = createOrcadRelay(registerCleanup)
  installOrcadOrcaAccount(runtime, relay, registerCleanup)
  return relay
}

export async function installOrcadConnectorHost(
  ...args: Parameters<typeof OrcadConnector.installOrcadConnector>
): Promise<ReturnType<typeof OrcadConnector.installOrcadConnector>> {
  const { installOrcadConnector } = await import('./orcad-connector')
  return installOrcadConnector(...args)
}

export function installOrcadOrcaAccount(
  runtime: {
    bots: { list: () => readonly unknown[] }
    serveOrcaProfile: (profileId: string) => void
    getConnectorCloud: () => null
  },
  relay: Pick<OrcadRelay, 'accountChanged' | 'signOutStarted'>,
  registerCleanup: (cleanup: BackendServiceCleanup) => void,
  profileId = orcadServedProfileId()
): void {
  if (profileId) {
    runtime.serveOrcaProfile(profileId)
  }
  if (!PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    installOrcaServerSignIn(null)
    return
  }
  const account = new OrcaAccountService({
    openBrowser: async () => {
      throw new Error(
        'This server has no browser. Sign it in from a paired client or `orca auth login`.'
      )
    },
    hooks: {
      onAuthMutation: () => {
        relay.accountChanged()
      },
      onBeforeSignOut: () => {
        relay.signOutStarted()
      }
    }
  })
  const server = new OrcaServerSignIn({ account })
  installOrcaServerSignIn(server)
  server.startDailyRefresh()
  registerCleanup(scheduleTeamPolicyRefresh(account))
  getAppEnvironment().onWillQuit(flushUnsavedCloudSessions)
  registerCleanup(() => installOrcaServerSignIn(null))
}
