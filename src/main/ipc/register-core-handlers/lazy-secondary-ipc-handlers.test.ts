import type { IpcMainInvokeEvent } from 'electron'
import { expect, it, vi } from 'vitest'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { StatsCollector } from '../../stats/collector'
import { registerLazySecondaryIpcHandlers } from './lazy-secondary-ipc-handlers'

const handlers = vi.hoisted(() => new Map<string, (event: IpcMainInvokeEvent) => unknown>())

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/orca-test' },
  ipcMain: {
    handle: (channel: string, listener: (event: IpcMainInvokeEvent) => unknown) =>
      handlers.set(channel, listener)
  }
}))

it('mounts the terminal preview without enabling provider setup on the desktop window', () => {
  registerLazySecondaryIpcHandlers(
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: lazy registration never reads this dependency.
    {} as Store,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: lazy registration never reads this dependency.
    {} as StatsCollector,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: lazy registration never reads this dependency.
    {} as OrcaRuntimeService
  )
  expect(handlers.has('terminalPreview:connect')).toBe(true)
  expect(
    [...handlers.keys()].filter((channel) =>
      /^(googleSetup|accounts|orcaAccount|mcpServers|claudeUsage|codexUsage):/.test(channel)
    )
  ).toEqual([])
})
