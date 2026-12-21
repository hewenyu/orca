import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSkillDiscoverySources } from './skill-discovery-sources'

describe('Muse skill discovery', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('excludes Muse roots in Orca Personal', () => {
    const configHome = join(tmpdir(), 'relocated-xdg-config')
    vi.stubEnv('XDG_CONFIG_HOME', configHome)
    const museRootPath = (args: Parameters<typeof buildSkillDiscoverySources>[0]) =>
      buildSkillDiscoverySources(args).find((source) => source.id === 'home-muse')?.path
    expect(museRootPath({ includeCwd: false })).toBeUndefined()
    expect(museRootPath({ homeDir: '/home/u', includeCwd: false, pathApi: posix })).toBeUndefined()
  })
})
