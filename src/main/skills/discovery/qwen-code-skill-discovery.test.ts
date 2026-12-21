import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSkillDiscoverySources } from './skill-discovery-sources'
import { clearSkillDiscoveryCaches, discoverSkillsOnTarget } from './skill-discovery-target'

describe('Qwen Code skill discovery', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    clearSkillDiscoveryCaches()
  })

  it('excludes Qwen Code home and project roots in Orca Personal', async () => {
    const base = join(tmpdir(), 'relocated-qwen-test', 'home')
    const qwenRootPath = (args: Parameters<typeof buildSkillDiscoverySources>[0]) =>
      buildSkillDiscoverySources(args).find((source) => source.id === 'home-qwen-code')?.path
    vi.stubEnv('QWEN_HOME', join(base, 'qwen-home'))
    expect(qwenRootPath({ homeDir: base, includeCwd: false })).toBeUndefined()
    expect(qwenRootPath({ homeDir: '/home/u', includeCwd: false, pathApi: posix })).toBeUndefined()

    const dir = await mkdtemp(join(tmpdir(), 'orca-qwen-skills-'))
    const home = join(dir, 'home')
    const repo = join(dir, 'repo')
    try {
      vi.stubEnv('HOME', home)
      vi.stubEnv('USERPROFILE', home)
      const homeSkillDir = join(home, '.qwen', 'skills', 'qwen-home-only')
      const repoSkillDir = join(repo, '.qwen', 'skills', 'qwen-repo-only')
      await mkdir(homeSkillDir, { recursive: true })
      await mkdir(repoSkillDir, { recursive: true })
      await writeFile(
        join(homeSkillDir, 'SKILL.md'),
        '---\nname: qwen-home-only\ndescription: Home skill\n---\n'
      )
      await writeFile(
        join(repoSkillDir, 'SKILL.md'),
        '---\nname: qwen-repo-only\ndescription: Repo skill\n---\n'
      )

      const result = await discoverSkillsOnTarget(
        { kind: 'native-host', cwd: repo, sourceKinds: ['home', 'repo'] },
        [],
        { providerRootOverrides: {} }
      )
      expect(result.skills.find((candidate) => candidate.name === 'qwen-home-only')).toBeUndefined()
      expect(result.skills.find((candidate) => candidate.name === 'qwen-repo-only')).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
