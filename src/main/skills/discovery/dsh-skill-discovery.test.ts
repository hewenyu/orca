import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSkillDiscoverySources } from './skill-discovery-sources'
import { clearSkillDiscoveryCaches, discoverSkillsOnTarget } from './skill-discovery-target'

describe('DSH skill discovery', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    clearSkillDiscoveryCaches()
  })

  it('excludes DSH home and project roots in Orca Personal', async () => {
    const dshHome = join(tmpdir(), 'relocated-dsh')
    vi.stubEnv('DSH_HOME', dshHome)
    const dshRootPath = (args: Parameters<typeof buildSkillDiscoverySources>[0]) =>
      buildSkillDiscoverySources(args).find((source) => source.id === 'home-dsh')?.path
    expect(dshRootPath({ includeCwd: false })).toBeUndefined()
    expect(dshRootPath({ homeDir: '/home/u', includeCwd: false, pathApi: posix })).toBeUndefined()

    const repo = await mkdtemp(join(tmpdir(), 'orca-dsh-project-skills-'))
    try {
      const dir = join(repo, '.dsh', 'skills', 'dsh-project')
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'SKILL.md'), '---\nname: dsh-project\ndescription: Example\n---\n')

      const result = await discoverSkillsOnTarget(
        { kind: 'native-host', cwd: repo, sourceKinds: ['repo'] },
        [],
        { providerRootOverrides: {} }
      )
      expect(result.skills.find((candidate) => candidate.name === 'dsh-project')).toBeUndefined()
    } finally {
      await rm(repo, { recursive: true, force: true })
    }
  })
})
