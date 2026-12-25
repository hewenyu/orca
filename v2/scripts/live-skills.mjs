import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { BUNDLED_SKILL_SOURCES } from '../../src/main/skills/bundled-skill-install/bundled-skill-sources.ts'

export async function skillsFixture(home) {
  const root = join(home, '.agents', 'skills')
  const folder = join(root, 'sun-test')
  const skill = join(folder, 'SKILL.md')
  const sample = '---\nname: sun-test\ndescription: A local skill for Sunshine.\n---\n# Test\n'
  await mkdir(folder, { recursive: true })
  await writeFile(skill, sample)
  async function during(child) {
    while (!existsSync(join(home, 'prefs-skill-recheck.png'))) {
      if (child.exitCode !== null || child.signalCode !== null) {
        return
      }
      await delay(25)
    }
    assert.equal(await readFile(skill, 'utf8'), sample)
    await writeFile(skill, `${sample}New content\n`)
  }
  async function verify() {
    assert.equal(existsSync(folder), false)
    for (const name of ['sunshine-cli', 'sunshine-orchestration']) {
      const source = BUNDLED_SKILL_SOURCES.find((s) => s.name === name)
      assert.ok(source)
      assert.equal(await readFile(join(root, name, 'SKILL.md'), 'utf8'), source.text)
    }
    console.log(
      'PASS both bundled skill files, delete cancellation, stale preview rejection and removal'
    )
  }
  return { during, verify }
}
