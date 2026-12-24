import type {
  BrowserClientHostPlacementPreference,
  BrowserPageCreationPlacement
} from '../../../../shared/browser/client-hosting/browser-client-host-placement'

const SERVER_ONLY_PLACEMENT = Object.freeze({ kind: 'server' as const })

export async function prepareRuntimeEnvironmentBrowserPlacement(
  _userDataPath: string,
  _args: {
    selector: string
    expectedPairingRevision?: number
    preference: BrowserClientHostPlacementPreference
    enabled: boolean
    requireStatus?: boolean
  }
): Promise<BrowserPageCreationPlacement> {
  return SERVER_ONLY_PLACEMENT
}
