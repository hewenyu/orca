import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSkillDiscoverySources } from './skill-discovery-sources'

describe('OpenCode skill discovery', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('excludes OpenCode roots in Orca Personal', () => {
    const configHome = join(tmpdir(), 'relocated-xdg-config')
    vi.stubEnv('XDG_CONFIG_HOME', configHome)
    const openCodeRootPath = (args: Parameters<typeof buildSkillDiscoverySources>[0]) =>
      buildSkillDiscoverySources(args).find((source) => source.id === 'home-opencode')?.path
    expect(openCodeRootPath({ includeCwd: false })).toBeUndefined()
    expect(
      openCodeRootPath({ homeDir: '/home/u', includeCwd: false, pathApi: posix })
    ).toBeUndefined()
  })
})
