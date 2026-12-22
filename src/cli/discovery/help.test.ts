import { describe, expect, it } from 'vitest'

import { findCommandSpec, isCommandGroup } from '../arguments/args'
import { LOCAL_COMMAND_SPECS } from '../specs/local-desktop'
import { formatCommandHelp, formatGroupHelp } from './help'

describe('formatGroupHelp', () => {
  it('reaches every command, hidden ones included, from its group typed by name', () => {
    for (const spec of LOCAL_COMMAND_SPECS) {
      for (let depth = 1; depth < spec.path.length; depth++) {
        const group = spec.path.slice(0, depth)
        if (findCommandSpec(LOCAL_COMMAND_SPECS, group)) {
          continue
        }
        expect(isCommandGroup(LOCAL_COMMAND_SPECS, group), group.join(' ')).toBe(true)
      }
    }
    expect(formatGroupHelp(LOCAL_COMMAND_SPECS, ['plugin', 'catalog'])).toContain('  add ')
    expect(formatGroupHelp(LOCAL_COMMAND_SPECS, ['plugin'])).toContain('  catalog add ')
  })
})

describe('formatCommandHelp', () => {
  it('keeps repository visibility controls local and excludes browser profiles', () => {
    const spec = findCommandSpec(LOCAL_COMMAND_SPECS, ['repo', 'set'])
    expect(spec?.allowedFlags).toContain('external-worktree-visibility')
    expect(spec?.allowedFlags).not.toContain('browser-profile')
    expect(formatCommandHelp(spec!)).not.toMatch(/--(browser-profile|environment|pairing-code)\b/)
  })

  it("shows terminal wait's --for conditions on terminal wait only", () => {
    const withConditions = LOCAL_COMMAND_SPECS.filter((spec) =>
      formatCommandHelp(spec).includes('exit|tui-idle')
    ).map((spec) => spec.path.join(' '))
    expect(withConditions).toEqual(['terminal wait'])
  })

  it("shows worktree rm's --force removal text on worktree rm only", () => {
    const withRemovalText = LOCAL_COMMAND_SPECS.filter((spec) =>
      formatCommandHelp(spec).includes('does not force branch deletion')
    ).map((spec) => spec.path.join(' '))
    expect(withRemovalText).toEqual(['worktree rm'])
  })

  it.each([
    ['worktree', 'create'],
    ['worktree', 'rm'],
    ['agent', 'launch']
  ])('documents every %s %s option', (...path) => {
    const spec = findCommandSpec(LOCAL_COMMAND_SPECS, path)
    expect(spec).toBeDefined()
    const optionsBlock =
      formatCommandHelp(spec!).split('\n\nNotes:')[0]?.split('\nOptions:\n')[1] ?? ''
    const bareFlags = optionsBlock
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^--[a-z0-9-]+$/.test(line))
    expect(bareFlags).toEqual([])
  })

  it('describes --force on every command that accepts it', () => {
    const bareForce = LOCAL_COMMAND_SPECS.filter((spec) => spec.allowedFlags.includes('force'))
      .filter((spec) =>
        formatCommandHelp(spec)
          .split('\n')
          .some((line) => line.trim() === '--force')
      )
      .map((spec) => spec.path.join(' '))
    expect(bareForce).toEqual([])
  })
})
