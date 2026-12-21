import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { HERMES_PLUGIN_NAME } from '../../../hermes/hermes-managed-plugin-source'
import { RuntimeClientSettingsController } from './runtime-client-settings'

const detectCli = vi.hoisted(() => vi.fn())

vi.mock('../../../claude/agent-view/agent-view-service', () => ({
  getClaudeAgentViewService: () => ({ reconcile: vi.fn().mockResolvedValue(undefined) })
}))
vi.mock('../../../agent-hooks/installation/local-agent-cli-presence', () => ({
  detectLocalManagedAgentCliPresence: detectCli
}))

describe('saving Hermes Arguments', () => {
  const originalHermesHome = process.env.HERMES_HOME
  let root = ''

  afterEach(() => {
    if (originalHermesHome === undefined) {
      delete process.env.HERMES_HOME
    } else {
      process.env.HERMES_HOME = originalHermesHome
    }
    rmSync(root, { recursive: true, force: true })
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  /** A Hermes home with an empty `work` profile, and a store holding default settings. */
  function setup() {
    root = mkdtempSync(join(tmpdir(), 'orca-hermes-arguments-'))
    process.env.HERMES_HOME = root
    const work = join(root, 'profiles', 'work')
    mkdirSync(work, { recursive: true })
    writeFileSync(join(work, 'config.yaml'), 'model: x\n')
    detectCli.mockResolvedValue({ hermes: { state: 'found' } })
    let stored: GlobalSettings = getDefaultSettings('/home/user')
    const store = {
      getSettings: () => stored,
      updateSettings: (updates: Partial<GlobalSettings>) => {
        stored = { ...stored, ...updates }
        return stored
      },
      runDurableMutation: <T>(mutate: () => { value: T }) => Promise.resolve(mutate().value)
    }
    return { work, controller: new RuntimeClientSettingsController(store) }
  }

  it('does not modify an old Hermes profile when a legacy client saves agent settings', async () => {
    const { work, controller } = setup()
    await controller.mutateAgentLaunch({
      type: 'user-arguments',
      agent: 'hermes',
      value: '-p work'
    })
    await controller.update({ agentDefaultArgs: { hermes: '-p work --debug' } })
    await vi.dynamicImportSettled()
    expect(existsSync(join(work, 'plugins', HERMES_PLUGIN_NAME, '__init__.py'))).toBe(false)
    expect(readFileSync(join(work, 'config.yaml'), 'utf-8')).toBe('model: x\n')
  })
})
