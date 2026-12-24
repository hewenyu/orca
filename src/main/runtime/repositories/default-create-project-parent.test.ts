import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultProjectsDirectory } from './default-create-project-parent'

const homes: string[] = []

afterEach(() => {
  for (const home of homes) {
    rmSync(home, { recursive: true, force: true })
  }
  homes.length = 0
})

function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'sunshine-projects-'))
  homes.push(home)
  return home
}

describe('defaultProjectsDirectory', () => {
  it('uses ~/sunshine/projects for a fresh home', () => {
    const home = tempHome()
    expect(defaultProjectsDirectory(home)).toBe(join(home, 'sunshine', 'projects'))
  })

  it('keeps ~/orca/projects when that folder already exists and sunshine/projects does not', () => {
    const home = tempHome()
    mkdirSync(join(home, 'orca', 'projects'), { recursive: true })
    expect(defaultProjectsDirectory(home)).toBe(join(home, 'orca', 'projects'))
  })

  it('prefers ~/sunshine/projects once that folder exists', () => {
    const home = tempHome()
    mkdirSync(join(home, 'orca', 'projects'), { recursive: true })
    mkdirSync(join(home, 'sunshine', 'projects'), { recursive: true })
    expect(defaultProjectsDirectory(home)).toBe(join(home, 'sunshine', 'projects'))
  })

  it('keeps ~/orca/projects when ~/sunshine/projects is a file', () => {
    const home = tempHome()
    mkdirSync(join(home, 'sunshine'), { recursive: true })
    writeFileSync(join(home, 'sunshine', 'projects'), '')
    mkdirSync(join(home, 'orca', 'projects'), { recursive: true })
    expect(defaultProjectsDirectory(home)).toBe(join(home, 'orca', 'projects'))
  })

  it('keeps ~/sunshine/projects as the create target when ~/orca/projects is a file', () => {
    const home = tempHome()
    mkdirSync(join(home, 'orca'), { recursive: true })
    writeFileSync(join(home, 'orca', 'projects'), '')
    expect(defaultProjectsDirectory(home)).toBe(join(home, 'sunshine', 'projects'))
  })
})
