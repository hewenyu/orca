import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { OrcaRuntimeService } from '../../orca-runtime'
import { z } from 'zod'
import { RpcDispatcher } from '../dispatcher'
import { defineMethod, type RpcAnyMethodDeclaration } from '../core'
import { ALL_RPC_METHODS } from '../methods/rpc-method-registry'
import { callerScopeOf } from '../server/pairing/device-principal'
import { reachesHostWindow } from '../../../bots/team-share/teammate-rules'

let dispatcher: RpcDispatcher
const ran: string[] = []

beforeEach(() => {
  vi.stubEnv('ORCA_TEST_PAIRED_DEVICE_AS_TEAMMATE', '1')
  const runtime = new OrcaRuntimeService()
  // Orchestration methods keep their own access check; none of these cases needs one.
  const methods: RpcAnyMethodDeclaration[] = ALL_RPC_METHODS.filter(
    (method) => !method.name.startsWith('orchestration.')
  )
  methods.push(
    defineMethod({
      name: 'test.unclassified',
      permission: 'workspace',
      share: 'not-shared',
      params: z.object({}),
      handler: () => ({})
    })
  )
  // Real names, permissions, shares and param schemas; handlers that only say they ran.
  dispatcher = new RpcDispatcher({
    runtime,
    methods: methods.map((method): RpcAnyMethodDeclaration => ({
      ...method,
      handler: () => {
        ran.push(method.name)
        return { ran: true }
      }
    }))
  })
})

afterEach(() => {
  installFakeAppEnvironment()
  vi.unstubAllEnvs()
  ran.length = 0
})

const DESK_B = {
  deviceId: 'desk-b',
  name: 'Desk B',
  scope: 'runtime',
  pairedAt: 0,
  lastSeenAt: 0
} as const

const asPairedDesktop = (method: string, params: unknown) =>
  dispatcher.dispatch(
    { id: 'r1', authToken: '', method, params },
    {
      callerScope: callerScopeOf(DESK_B),
      pairedDeviceId: 'desk-b',
      clientKind: 'runtime'
    }
  )

it('opens a file in a shared list beside the owner’s tabs, moving no screen but the caller’s', () => {
  expect(reachesHostWindow('files.open', { worktree: 'id:wt', relativePath: 'a.ts' })).toBe(false)
})

it('lets a call that moves only the teammate’s own screen past the host-window check', async () => {
  // Past it, the tier's own check refuses a workspace that isn't the agent's.
  const activated = await asPairedDesktop('session.tabs.activate', {
    worktree: 'id:wt',
    tabId: 't',
    navigation: 'caller'
  })
  expect(activated).not.toMatchObject({
    error: { message: expect.stringContaining('their own computer') }
  })
})

it('leaves the tier’s refusals of the host’s own screen in place', async () => {
  for (const [method, params] of [
    ['browser.screencast.reclaimForDesktop', { browserPageId: 'owners-page', all: true }],
    ['ui.set', { sidebarOpen: false }],
    ['settings.update', { key: 'x', value: 1 }],
    ['test.unclassified', {}]
  ] as const) {
    expect(await asPairedDesktop(method, params), method).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
  }
  expect(ran).toEqual([])
  // The host-window check refuses an unclassified method on its own too, for either tier.
  expect(reachesHostWindow('test.unclassified', {})).toBe(true)
})

it('admits an emulator attach without opening a tab on the host', async () => {
  // Its attach sends the host's window no tab and no focus (teammate-emulator-stream.test.ts).
  expect(
    await asPairedDesktop('emulator.attach', { worktree: 'id:wt', focus: true })
  ).toMatchObject({ ok: true })
  expect(ran).toEqual(['emulator.attach'])
  // Naming another screen still moves it, so the fence refuses that as for any method.
  expect(reachesHostWindow('emulator.attach', { worktree: 'id:wt', navigation: 'host' })).toBe(true)
})

it('is never a teammate in a shipped build, whatever the switch says', () => {
  installFakeAppEnvironment({ isPackaged: () => true })
  expect(callerScopeOf(DESK_B)).toMatchObject({ kind: 'runtime-paired' })
})

it('refuses nonlocal navigation and retired browser methods', () => {
  expect(
    reachesHostWindow('session.tabs.activate', {
      worktree: 'id:wt',
      tabId: 't',
      navigation: 'host',
      placement: { groupId: 'g' }
    })
  ).toBe(true)
  expect(reachesHostWindow('browser.goto', { page: 'anonymous-page' })).toBe(true)
})
