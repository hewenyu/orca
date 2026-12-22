import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LOCAL_DESKTOP_RPC_CONFIG } from '../local-desktop-rpc'
import '../../../../../shared/remote-runtime/protocol/protocol-version'
import {
  BROWSER_CLIENT_HOST_RUNTIME_CAPABILITY,
  BROWSER_NETWORK_TUNNEL_RUNTIME_CAPABILITY
} from '../../../../../shared/browser/runtime/browser-runtime-capabilities'
import { getBrowserHostLeaseRegistry } from '../../../browser-host/leases/browser-host-lease-registry-instance'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { RpcDispatcher } from '../../dispatcher'
import { callerScopeOf } from '../../server/pairing/device-principal'

let hostRuntime: OrcaRuntimeService
let dispatcher: RpcDispatcher

beforeEach(() => {
  vi.stubEnv('ORCA_TEST_PAIRED_DEVICE_AS_TEAMMATE', '1')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the tunnel method and lease registry read only these accessors.
  hostRuntime = {
    getRuntimeId: () => 'runtime-a',
    getStartedAt: () => 1,
    registerSubscriptionCleanup: () => {}
  } as unknown as OrcaRuntimeService
  dispatcher = new RpcDispatcher({ runtime: hostRuntime, ...LOCAL_DESKTOP_RPC_CONFIG })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const lease = (browserHostClientId: string, pairedDeviceId: string) =>
  getBrowserHostLeaseRegistry(hostRuntime).attach({
    browserHostClientId,
    connectionId: `${pairedDeviceId}-control`,
    pairedDeviceId,
    hostCapabilities: ['webview']
  }).lease

async function tunnelAsTeammate(owned: ReturnType<typeof lease>): Promise<string> {
  const replies: string[] = []
  await dispatcher.dispatchStreaming(
    {
      id: 'tunnel',
      authToken: '',
      method: 'network.browserTunnel',
      params: {
        authorityRuntimeId: 'runtime-a',
        authorityEpoch: owned.authorityEpoch,
        browserHostClientId: owned.browserHostClientId,
        browserHostGeneration: owned.browserHostGeneration,
        executionHost: { kind: 'native', runtimeId: 'runtime-a', revision: 1 }
      }
    },
    (reply) => replies.push(reply),
    {
      callerScope: callerScopeOf({
        deviceId: 'desk-b',
        name: 'Desk B',
        scope: 'runtime',
        pairedAt: 0,
        lastSeenAt: 0
      }),
      connectionId: 'desk-b-connection',
      clientKind: 'runtime',
      pairedDeviceId: 'desk-b',
      clientCapabilities: [
        BROWSER_CLIENT_HOST_RUNTIME_CAPABILITY,
        BROWSER_NETWORK_TUNNEL_RUNTIME_CAPABILITY
      ],
      sendBinary: vi.fn(() => true),
      registerBinaryMessageHandler: vi.fn(() => () => {})
    }
  )
  return JSON.parse(replies[0]!).error.code
}

it('rejects the retired browser tunnel even with a current client lease', async () => {
  const others = lease('host-owner', 'desk-owner')
  const own = lease('host-owner', 'desk-b')
  for (const attempt of [others, own]) {
    expect(['forbidden', 'method_not_found']).toContain(await tunnelAsTeammate(attempt))
  }
})
