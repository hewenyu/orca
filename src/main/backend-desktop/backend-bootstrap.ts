import { randomUUID } from 'node:crypto'
import { app, type MessagePortMain, type UtilityProcess } from 'electron'
import {
  createDesktopOwnerWatchServer,
  readDesktopOwnerIdentity,
  type DesktopOwnerWatchHandle
} from '../backend/backend-desktop-owner-watch'
import {
  BACKEND_CAPABILITIES,
  type BackendBootstrap
} from '../../shared/backend/backend-service-contract'
import { mainProcessState } from '../startup/main-process-state'
import { resolvedWslHostsGate } from '../wsl/host-lifecycle/wsl-host-gate'

export let capturedBootstrap: BackendBootstrap | undefined
// Replacement children retry the same launch until the profile records it.
const desktopLaunchId = randomUUID()

/** Capture paths before the development window name is applied. */
export function captureBackendBootstrap(): void {
  const ns = mainProcessState.devAgentHookEndpointNamespace
  capturedBootstrap = {
    protocol: 1,
    requiredCapabilities: [...BACKEND_CAPABILITIES],
    services: ['runtime'],
    build: app.getVersion(),
    paths: { userData: app.getPath('userData') },
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    ...(ns ? { agentHookEndpointNamespace: ns } : {})
  }
}

/** Carries main's identity, so the backend can tell main's death from a reused pid. */
export function sendBackendBootstrap(
  child: UtilityProcess,
  port: MessagePortMain,
  isCurrent: () => boolean
): () => void {
  let ownerWatch: DesktopOwnerWatchHandle | undefined
  let closed = false
  void Promise.all([readDesktopOwnerIdentity(), createDesktopOwnerWatchServer()]).then(
    ([desktopOwner, watchHandle]) => {
      if (closed || !isCurrent()) {
        watchHandle?.close()
        port.close()
        return
      }
      ownerWatch = watchHandle
      const owner =
        desktopOwner && watchHandle
          ? { ...desktopOwner, socketPath: watchHandle.socketPath }
          : desktopOwner
      child.postMessage(
        {
          type: 'bootstrap',
          config: capturedBootstrap && {
            ...capturedBootstrap,
            desktopOwner: owner,
            desktopLaunchId,
            // Resolved by now: main awaits the gate before it starts any backend.
            wslHostsGate: resolvedWslHostsGate()
          }
        },
        [port]
      )
    }
  )
  return () => ((closed = true), ownerWatch?.close(), (ownerWatch = undefined))
}
