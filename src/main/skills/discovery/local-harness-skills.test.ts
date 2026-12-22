import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { clearSkillDiscoveryCaches, discoverSkillsOnTarget } from './skill-discovery-target'

it('discovers personal and project skills only for the three local CLIs and shared folders', async () => {
  const home = await mkdtemp(join(tmpdir(), 'yueban-skills-'))
  const cwd = join(home, 'project')
  try {
    vi.stubEnv('HOME', home)
    vi.stubEnv('USERPROFILE', home)
    const skills = [
      [home, '.claude', 'design-review'],
      [home, '.gemini/antigravity-cli', 'visual-check'],
      [cwd, '.codex', 'code-review'],
      [cwd, '.agents', 'common'],
      [cwd, '.dsh', 'removed-project'],
      [home, '.qwen', 'removed-home']
    ] as const
    for (const [base, folder, name] of skills) {
      const dir = join(base, folder, 'skills', name)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Example\n---\n`)
    }
    const result = await discoverSkillsOnTarget(
      { kind: 'native-host', cwd, sourceKinds: ['home', 'repo'] },
      [],
      { providerRootOverrides: {} }
    )
    expect(result.skills.map((skill) => skill.name).sort()).toEqual([
      'code-review',
      'common',
      'design-review',
      'visual-check'
    ])
  } finally {
    vi.unstubAllEnvs()
    clearSkillDiscoveryCaches()
    await rm(home, { recursive: true, force: true })
  }
})
