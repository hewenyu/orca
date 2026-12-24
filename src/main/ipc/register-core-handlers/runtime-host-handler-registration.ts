import type { Store } from '../../persistence/loading-store/store'
import { registerRuntimeEnvironmentHandlers } from '../runtime-environments/runtime-environments'

export async function registerRuntimeHostHandlers(
  store: Store,
  readDesktopConnectorAccount: () => string | null,
  hostInitialization?: Promise<void>,
  shouldSkipRemoteLayoutFrame?: (environmentId: string) => boolean
): Promise<void> {
  await registerRuntimeEnvironmentHandlers(
    store,
    readDesktopConnectorAccount,
    hostInitialization,
    shouldSkipRemoteLayoutFrame
  )
}
