import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../../runtime/rpc/dispatcher'
import { DEFAULT_RPC_DISPATCH_CONFIG } from '../../runtime/rpc/methods/eager-rpc-method-registry'
import type { EmulatorBridge } from '../../emulator/emulator-bridge'
import type { EmulatorSessionInfo } from '../../emulator/emulator-types'
import { NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY } from '../../../shared/remote-runtime/protocol/workspace-ports-runtime-capabilities'
import { ownerUntouchedBy } from './owner-untouched-by.test-support'
import { OTHER, rig, settleTeammateRig, SCOPE } from './teammate-tabs.test-support'

afterEach(settleTeammateRig)

function simulatorOnTheHost(r: Awaited<ReturnType<typeof rig>>) {
  const info: EmulatorSessionInfo = {
    deviceUdid: 'SIM-1',
    streamUrl: 'http://127.0.0.1:47100/stream.mjpeg',
    wsUrl: 'ws://127.0.0.1:47100/ws',
    backend: 'ios',
    streamCodec: 'mjpeg'
  }
  const active = new Map<string, EmulatorSessionInfo>()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a fake of only the bridge calls attach and a pane's shutdown make.
  const bridge = {
    getActiveForWorktree: (worktreeId?: string) => (worktreeId && active.get(worktreeId)) || null,
    getReusableActiveForWorktree: async (worktreeId: string) => active.get(worktreeId) ?? null,
    listAllDevices: async () => [
      { id: 'SIM-1', name: 'iPhone 16', backend: 'ios', state: 'booted', isAvailable: true }
    ],
    stopActiveForSwitch: async () => null,
    acquireHelperForDevice: async () => ({ info, release: async () => {} }),
    registerActiveEmulator: (worktreeId: string, session: EmulatorSessionInfo) =>
      void active.set(worktreeId, session)
  } as unknown as EmulatorBridge
  r.runtime.setEmulatorBridge(bridge)
}

function desktops(r: Awaited<ReturnType<typeof rig>>) {
  const dispatcher = new RpcDispatcher({ runtime: r.runtime, ...DEFAULT_RPC_DISPATCH_CONFIG })
  const context = (deviceId: string) => ({
    pairedDeviceId: deviceId,
    connectionId: `socket-${deviceId}`,
    clientKind: 'runtime' as const,
    clientCapabilities: [NETWORK_PORT_FORWARD_RUNTIME_CAPABILITY],
    callerScope: deviceId.startsWith('mate-')
      ? SCOPE
      : deviceId.startsWith('other-')
        ? { ...SCOPE, ...OTHER }
        : { kind: 'runtime-paired' as const, grants: [] }
  })
  const call = async (deviceId: string, method: string, params: unknown) => {
    const reply = await dispatcher.dispatch(
      { id: `${method}-${randomUUID()}`, authToken: '', method, params },
      context(deviceId)
    )
    expect(reply, JSON.stringify(reply)).toMatchObject({ ok: true })
    return reply
  }
  const refuseForward = async (deviceId: string) => {
    const reply = vi.fn()
    const code = deviceId === 'owner-desk' ? 'method_not_found' : 'forbidden'
    await dispatcher.dispatchStreamingObjects(
      { id: 'forward', authToken: '', method: 'network.portForward', params: {} },
      reply,
      context(deviceId)
    )
    expect(reply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ code })
      })
    )
  }
  return { call, refuseForward }
}

it('keeps local emulator attachments out of the owner window and rejects legacy port forwarding', async () => {
  const r = await rig()
  simulatorOnTheHost(r)
  const { call, refuseForward } = desktops(r)
  // The owner's window is open, so anything the attach sent it would land there.
  r.runtime.attachWindow(1)

  await ownerUntouchedBy(
    r,
    async () => {
      const autoAttachCalls: unknown[][] = []
      const previousNotifier = r.runtime['notifier']!
      r.runtime.setNotifier({
        ...previousNotifier,
        emulatorAutoAttach: (worktreeId: string, info: EmulatorSessionInfo, openTab?: boolean) => {
          autoAttachCalls.push([worktreeId, info, openTab])
          return previousNotifier.emulatorAutoAttach?.(worktreeId, info, openTab)
        }
      })
      const attached = await call('mate-desk', 'emulator.attach', {
        worktree: r.home,
        backend: 'ios',
        focus: true
      })
      expect(attached).toMatchObject({
        result: { attached: true, info: { deviceUdid: 'SIM-1' } }
      })
      // Only the session, for a pane the owner already shows; no tab opens and nothing focuses.
      expect(autoAttachCalls).toEqual([
        [r.home, expect.objectContaining({ deviceUdid: 'SIM-1' }), false]
      ])
      await refuseForward('mate-desk')
    },
    { shownPaneFacts: ['emulatorAutoAttach'] }
  )
  await refuseForward('other-desk')
  await refuseForward('owner-desk')
})
