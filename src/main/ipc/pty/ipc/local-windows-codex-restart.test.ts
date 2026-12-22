import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { runPtyIpcSpawn } from './spawn-run'
import { makeRuntimePtySpawnTestDeps } from '../runtime/spawn-preflight-test-deps-fixture'
import type { PtySpawnIpcDeps } from './spawn-types'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'

it('uses the ordinary local replacement stop even if old Windows settings enabled account sharing', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'yueban-codex-restart-'))
  const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  try {
    const stopReplacedPty = vi.fn(async () => {
      throw new Error('Old PTY reached the replacement stop')
    })
    const deps: PtySpawnIpcDeps = {
      ...makeRuntimePtySpawnTestDeps(),
      getSettings: () => ({
        ...getDefaultSettings(dataDir),
        terminalWindowsShell: 'powershell.exe',
        codexShareHistoryAcrossAccounts: true
      }),
      transitionSpawnHiddenRendererPtyDeliveryState: () => {},
      syncPtyBackgroundedDelivery: () => {},
      stopReplacedPty
    }
    const id = '00000000-0000-4000-8000-000000000726'
    await expect(
      runPtyIpcSpawn(deps, {
        cols: 80,
        rows: 24,
        launchAgent: 'codex',
        command: `codex resume ${id}`,
        replacesPtyId: 'pty-old',
        resumeProviderSession: {
          key: 'session_id',
          id,
          transcriptPath: `D:\\.codex\\sessions\\rollout-${id}.jsonl`
        }
      })
    ).rejects.toThrow('Old PTY reached the replacement stop')
    expect(stopReplacedPty).toHaveBeenCalledOnce()
  } finally {
    platform.mockRestore()
    await rm(dataDir, { recursive: true, force: true })
  }
})
