import { describe, expect, it } from 'vitest'

import {
  effectiveAllowedFlags,
  findCommandSpec,
  isCommandGroup,
  parseArgs,
  validateCommandAndFlags,
  visibleAllowedFlags
} from '../arguments/args'
import { COMMAND_SPECS } from '../specs'
import { buildAgentContext } from './agent-context'
import { formatCommandHelp, formatGroupHelp } from './help'
import { ROOT_HELP_TEXT_PRIMARY } from './root-help-text-primary'
import { ROOT_HELP_TEXT_SECONDARY } from './root-help-text-secondary'

describe('formatGroupHelp', () => {
  it('reaches every command, hidden ones included, from its group typed by name', () => {
    for (const spec of COMMAND_SPECS) {
      for (let depth = 1; depth < spec.path.length; depth++) {
        const group = spec.path.slice(0, depth)
        if (findCommandSpec(COMMAND_SPECS, group)) {
          continue
        }
        expect(isCommandGroup(COMMAND_SPECS, group), group.join(' ')).toBe(true)
      }
    }
    expect(formatGroupHelp(COMMAND_SPECS, ['bot', 'look-around'])).toContain('  set ')
    expect(formatGroupHelp(COMMAND_SPECS, ['bot'])).not.toContain('  look-around set ')
  })
})

describe('formatCommandHelp', () => {
  it("shows terminal wait's --for conditions on terminal wait only", () => {
    const withConditions = COMMAND_SPECS.filter((spec) =>
      formatCommandHelp(spec).includes('exit|tui-idle')
    ).map((spec) => spec.path.join(' '))
    expect(withConditions).toEqual(['terminal wait'])
  })

  it("shows worktree rm's --force removal text on worktree rm only", () => {
    const withRemovalText = COMMAND_SPECS.filter((spec) =>
      formatCommandHelp(spec).includes('does not force branch deletion')
    ).map((spec) => spec.path.join(' '))
    expect(withRemovalText).toEqual(['worktree rm'])
  })

  it.each([
    ['orchestration', 'send'],
    ['worktree', 'create'],
    ['worktree', 'rm'],
    ['agent', 'launch']
  ])('documents every %s %s option', (...path) => {
    const spec = findCommandSpec(COMMAND_SPECS, path)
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
    const bareForce = COMMAND_SPECS.filter((spec) => spec.allowedFlags.includes('force'))
      .filter((spec) =>
        formatCommandHelp(spec)
          .split('\n')
          .some((line) => line.trim() === '--force')
      )
      .map((spec) => spec.path.join(' '))
    expect(bareForce).toEqual([])
  })

  it('hides Phase 1 stripped flags from help and agent-context while validation still accepts them', () => {
    const sendSpec = findCommandSpec(COMMAND_SPECS, ['orchestration', 'send'])!
    expect(effectiveAllowedFlags(sendSpec)).toEqual(
      expect.arrayContaining(['environment', 'pairing-code', 'on', 'on-client'])
    )
    expect(visibleAllowedFlags(sendSpec)).not.toEqual(
      expect.arrayContaining(['environment', 'pairing-code', 'on', 'on-client'])
    )

    const paths = COMMAND_SPECS.map((spec) => spec.path)
    const parsed = parseArgs(
      ['orchestration', 'send', '--subject', 'hi', '--on', 'remote-box'],
      paths,
      COMMAND_SPECS
    )
    expect(() => validateCommandAndFlags(COMMAND_SPECS, parsed)).not.toThrow()

    const sendHelp = formatCommandHelp(sendSpec)
    expect(sendHelp).not.toContain('--on ')
    expect(sendHelp).not.toContain('--on-client')
    expect(sendHelp).not.toContain('--environment')
    expect(sendHelp).not.toContain('--pairing-code')

    const repoSetSpec = findCommandSpec(COMMAND_SPECS, ['repo', 'set'])!
    expect(effectiveAllowedFlags(repoSetSpec)).toContain('browser-profile')
    expect(visibleAllowedFlags(repoSetSpec)).not.toContain('browser-profile')

    const worktreeCreateSpec = findCommandSpec(COMMAND_SPECS, ['worktree', 'create'])!
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('host')
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('parent-environment')

    const automationsCreateSpec = findCommandSpec(COMMAND_SPECS, ['automations', 'create'])!
    expect(visibleAllowedFlags(automationsCreateSpec)).toContain('on')

    const gmailSearchSpec = findCommandSpec(COMMAND_SPECS, ['gmail', 'search'])!
    expect(visibleAllowedFlags(gmailSearchSpec)).toContain('page')
    expect(formatCommandHelp(gmailSearchSpec)).not.toContain('orca tab list')

    const googleSetupStartSpec = findCommandSpec(COMMAND_SPECS, ['bot', 'google-setup', 'start'])!
    expect(visibleAllowedFlags(googleSetupStartSpec)).not.toContain('page')
    const googleSetupHelp = formatCommandHelp(googleSetupStartSpec)
    expect(googleSetupHelp).toContain('Setup path (guide-browser)')
    expect(googleSetupHelp).not.toContain('edit, diff, or both')

    const projectSetupSpec = findCommandSpec(COMMAND_SPECS, ['project', 'setup-existing-folder'])!
    expect(visibleAllowedFlags(projectSetupSpec)).toContain('host')

    const context = buildAgentContext(COMMAND_SPECS)
    for (const entry of context.commands) {
      expect(entry.flags).not.toContain('environment')
      expect(entry.flags).not.toContain('pairing-code')
      expect(entry.flags).not.toContain('on-client')
      expect(entry.flags).not.toContain('include-remote')
      expect(entry.flags).not.toContain('parent-environment')
      expect(entry.flags).not.toContain('browser-profile')
    }
  })

  it('omits stripped Phase 1 sections from root help text', () => {
    const rootHelp = [ROOT_HELP_TEXT_PRIMARY, ROOT_HELP_TEXT_SECONDARY].join('\n')
    expect(rootHelp).not.toContain('Accounts:')
    expect(rootHelp).not.toContain('Hosts:')
    expect(rootHelp).not.toContain('Environments:')
    expect(rootHelp).not.toContain('MCP servers:')
    expect(rootHelp).not.toContain('Mobile Emulator')
    expect(rootHelp).not.toContain('Browser Automation:')
    expect(rootHelp).not.toContain('Browser Workflow:')
    expect(rootHelp).not.toContain('Browser Options:')
    expect(rootHelp).not.toContain('--pairing-code')
    expect(rootHelp).not.toContain('--environment')
    expect(rootHelp).not.toContain('--browser-profile')
    expect(rootHelp).not.toContain('--parent-environment')
    expect(rootHelp).toContain('orchestration worker-start')
    expect(rootHelp).toContain('orchestration brief')
  })
})
