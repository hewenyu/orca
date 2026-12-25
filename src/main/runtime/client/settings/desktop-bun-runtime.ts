import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import {
  ORCA_APP_RESOURCES_PATH_ENV,
  ORCA_DISABLE_BUN_AOT_RUNTIME_ENV
} from '../../../../shared/runtime/desktop-bun-aot-runtime'
import type { Store } from '../../../persistence/loading-store/store'
import { BunAotRuntimeManager } from '../../bun-aot-runtime-manager'
import {
  getActiveBunAotRolloutPolicy,
  readCachedBunAotRolloutPolicy
} from '../../bun-aot-rollout-policy-live-update'
import {
  createInitialEarlyBunAotSafetyState,
  runBunAotBootPreparation
} from '../../bun-aot-runtime-early-safety'
import { writeBunAotDisabledAfterFailureMarker } from '../../bun-aot-runtime-boot'

type Action = 'status' | 'install' | 'cancel' | 'remove'

// One orcad process owns one profile. Neither an RPC nor a UI URL can supply a binary path.
let controller: ReturnType<typeof createHelperController> | undefined

export async function prepareDesktopHelpers(store: Store, userDataPath: string) {
  const appVersion = getAppEnvironment().getVersion()
  const resourcesPath = process.env[ORCA_APP_RESOURCES_PATH_ENV]
  const state = createInitialEarlyBunAotSafetyState()
  // Standalone profiles require explicit opt-in. Keep the upstream failure marker, emergency
  // kill switch and fallback observer even when a release includes the helper bundle.
  if (store.getSettings().experimentalBunAotRuntime === true) {
    await runBunAotBootPreparation({
      state,
      store,
      userDataPath,
      appVersion,
      resourcesPath,
      isPackaged: true
    })
  }
  controller = createHelperController(store, userDataPath, appVersion, resourcesPath, state)
}

function createHelperController(
  store: Store,
  userDataPath: string,
  appVersion: string,
  resourcesPath: string | undefined,
  state: ReturnType<typeof createInitialEarlyBunAotSafetyState>
) {
  const policy = readCachedBunAotRolloutPolicy(userDataPath, appVersion).catch(() => null)
  let disabled = process.env[ORCA_DISABLE_BUN_AOT_RUNTIME_ENV] === '1'
  const manager = new BunAotRuntimeManager(userDataPath, appVersion, {
    resourcesPath,
    getRolloutState: () => ({
      enrolledByRollout: false,
      killSwitched:
        disabled || getActiveBunAotRolloutPolicy(userDataPath, appVersion)?.killSwitch === true,
      disabledAfterFailure: state.disabledAfterFailure
    }),
    onCircuitBreakerCleared: () => {
      state.disabledAfterFailure = false
      state.earlyFallbackCount = 0
    },
    onNoExecInstallFailure: () => {
      state.disabledAfterFailure = true
      void writeBunAotDisabledAfterFailureMarker(userDataPath, appVersion, 'noexec_filesystem')
    }
  })
  let installing: Promise<void> | undefined
  let failure: string | null = null
  let cancelled = false
  let removing = false
  async function setEnabled(enabled: boolean) {
    await store.updateSettingsAndFlush({
      experimentalBunAotRuntime: enabled,
      experimentalBunAotRuntimeOptOut: !enabled
    })
  }
  async function install() {
    const status = await manager.install()
    if (status.state === 'ready' && !cancelled) {
      await setEnabled(true)
      if (cancelled) {
        await setEnabled(false)
      }
    }
  }
  return async (action: Action) => {
    disabled =
      process.env[ORCA_DISABLE_BUN_AOT_RUNTIME_ENV] === '1' || (await policy)?.killSwitch === true
    if (action === 'install' && !installing && !removing) {
      cancelled = false
      failure = null
      installing = install()
        .catch((error: unknown) => {
          failure = error instanceof Error ? error.message : 'Could not install runtime.'
        })
        .finally(() => {
          installing = undefined
        })
    }
    if (action === 'cancel' && installing) {
      cancelled = true
      manager.cancel()
      await installing
    }
    if (action === 'remove' && !removing) {
      removing = true
      try {
        cancelled = true
        manager.cancel()
        await installing
        await setEnabled(false)
        await manager.remove()
        failure = null
      } finally {
        removing = false
      }
    }
    const { binaryPath: _private, ...status } = await manager.getStatus()
    return {
      ...status,
      enabled: store.getSettings().experimentalBunAotRuntime === true,
      busy: !!installing || removing,
      error: failure ?? status.error
    }
  }
}

export function desktopHelpers(action: Action) {
  if (!controller) {
    throw new Error('Standalone desktop host required.')
  }
  return controller(action)
}
