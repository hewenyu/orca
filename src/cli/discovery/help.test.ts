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
    expect(formatGroupHelp(COMMAND_SPECS, ['orchestration'])).not.toContain('  worker-retain ')
    const hiddenOnlySpecs = [
      {
        path: ['sample', 'nested', 'set'],
        hidden: true,
        summary: 'Hidden nested action',
        usage: 'orca sample nested set',
        allowedFlags: []
      },
      {
        path: ['sample', 'list'],
        summary: 'Visible action',
        usage: 'orca sample list',
        allowedFlags: []
      }
    ]
    expect(formatGroupHelp(hiddenOnlySpecs, ['sample', 'nested'])).toContain('  set ')
    expect(formatGroupHelp(hiddenOnlySpecs, ['sample'])).not.toContain('  nested set ')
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
      expect.arrayContaining([
        'environment',
        'pairing-code',
        'on',
        'on-client',
        'chat',
        'item',
        'file'
      ])
    )
    expect(visibleAllowedFlags(sendSpec)).not.toEqual(
      expect.arrayContaining([
        'environment',
        'pairing-code',
        'on',
        'on-client',
        'chat',
        'item',
        'file'
      ])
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
    expect(sendHelp).not.toContain('--chat')
    expect(sendHelp).not.toContain('--item')
    expect(sendHelp).not.toContain('--file ')

    const repoSetSpec = findCommandSpec(COMMAND_SPECS, ['repo', 'set'])!
    expect(effectiveAllowedFlags(repoSetSpec)).toContain('browser-profile')
    expect(visibleAllowedFlags(repoSetSpec)).not.toContain('browser-profile')

    const worktreeCreateSpec = findCommandSpec(COMMAND_SPECS, ['worktree', 'create'])!
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('host')
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('parent-environment')
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('linear-issue')
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('gitlab-issue')
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('gitlab-mr')
    expect(visibleAllowedFlags(worktreeCreateSpec)).not.toContain('reference-site')

    const worktreeSetSpec = findCommandSpec(COMMAND_SPECS, ['worktree', 'set'])!
    expect(visibleAllowedFlags(worktreeSetSpec)).not.toContain('linear-issue')
    expect(visibleAllowedFlags(worktreeSetSpec)).not.toContain('gitlab-issue')
    expect(visibleAllowedFlags(worktreeSetSpec)).not.toContain('gitlab-mr')
    const worktreeSetHelp = formatCommandHelp(worktreeSetSpec)
    expect(worktreeSetHelp).not.toContain('--gitlab-issue')
    expect(worktreeSetHelp).not.toContain('--gitlab-mr')

    const worktreeActivateSpec = findCommandSpec(COMMAND_SPECS, ['worktree', 'activate'])!
    expect(formatCommandHelp(worktreeActivateSpec)).not.toContain('waking a sleeping recipe VM')

    const referenceAddSpec = findCommandSpec(COMMAND_SPECS, ['reference', 'add'])!
    expect(visibleAllowedFlags(referenceAddSpec)).not.toContain('reference-site')

    const referenceFindSpec = findCommandSpec(COMMAND_SPECS, ['reference', 'find'])!
    const referenceFindHelp = formatCommandHelp(referenceFindSpec)
    expect(referenceFindHelp).not.toContain('<url-or-issue-key>')
    expect(referenceFindHelp).not.toContain('Issue keys')

    const skillsGetSpec = findCommandSpec(COMMAND_SPECS, ['skills', 'get'])!
    const skillsGetHelp = formatCommandHelp(skillsGetSpec)
    expect(skillsGetHelp).toContain('sunshine-cli')
    expect(skillsGetHelp).toContain('sunshine-orchestration')
    expect(skillsGetHelp).not.toContain('orca-cli')
    expect(skillsGetHelp).not.toContain('Orca')

    expect(findCommandSpec(COMMAND_SPECS, ['vm', 'recipe', 'doctor'])).toBeUndefined()
    expect(findCommandSpec(COMMAND_SPECS, ['vm', 'env', 'doctor'])).toBeUndefined()
    expect(findCommandSpec(COMMAND_SPECS, ['project', 'setup-create'])).toBeUndefined()
    expect(findCommandSpec(COMMAND_SPECS, ['project', 'setup-update'])).toBeUndefined()
    expect(findCommandSpec(COMMAND_SPECS, ['project', 'setup-delete'])).toBeUndefined()

    const openSpec = findCommandSpec(COMMAND_SPECS, ['open'])!
    expect(visibleAllowedFlags(openSpec)).not.toContain('bot')

    const pairSpec = findCommandSpec(COMMAND_SPECS, ['pair'])!
    expect(visibleAllowedFlags(pairSpec)).not.toContain('relay')
    expect(visibleAllowedFlags(pairSpec)).not.toContain('grant-desktop-control')

    const pairMobileSpec = findCommandSpec(COMMAND_SPECS, ['pair', 'mobile'])!
    expect(visibleAllowedFlags(pairMobileSpec)).not.toContain('target-host')

    const workerStartSpec = findCommandSpec(COMMAND_SPECS, ['orchestration', 'worker-start'])!
    expect(visibleAllowedFlags(workerStartSpec)).not.toContain('item')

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
      expect(entry.flags).not.toContain('linear-issue')
      expect(entry.flags).not.toContain('gitlab-issue')
      expect(entry.flags).not.toContain('gitlab-mr')
      expect(entry.flags).not.toContain('reference-site')
    }
  })

  it('omits stripped Phase 1 sections from root help text', () => {
    const rootHelp = [ROOT_HELP_TEXT_PRIMARY, ROOT_HELP_TEXT_SECONDARY].join('\n')
    expect(rootHelp).not.toContain('Accounts:')
    expect(rootHelp).not.toContain('Hosts:')
    expect(rootHelp).not.toContain('Environments:')
    expect(rootHelp).not.toContain('Environment Recipes:')
    expect(rootHelp).not.toContain('vm recipe doctor')
    expect(rootHelp).not.toContain('vm env doctor')
    expect(rootHelp).not.toContain('project setup-create')
    expect(rootHelp).not.toContain('project setup-update')
    expect(rootHelp).not.toContain('project setup-delete')
    expect(rootHelp).not.toContain('waking a sleeping recipe VM')
    expect(rootHelp).not.toContain('MCP servers:')
    expect(rootHelp).not.toContain('Mobile Emulator')
    expect(rootHelp).not.toContain('Browser Automation:')
    expect(rootHelp).not.toContain('Browser Workflow:')
    expect(rootHelp).not.toContain('Browser Options:')
    expect(rootHelp).not.toContain('--pairing-code')
    expect(rootHelp).not.toContain('--environment')
    expect(rootHelp).not.toContain('--browser-profile')
    expect(rootHelp).not.toContain('--parent-environment')
    expect(rootHelp).not.toContain('orca serve')
    expect(rootHelp).not.toContain('--linear-issue')
    expect(rootHelp).not.toContain('--gitlab-issue')
    expect(rootHelp).not.toContain('--gitlab-mr')
    expect(rootHelp).not.toContain('issue key')
    expect(rootHelp).not.toContain('Orca')
    expect(rootHelp).toContain('orchestration worker-start')
    expect(rootHelp).toContain('orchestration brief')
  })
})
