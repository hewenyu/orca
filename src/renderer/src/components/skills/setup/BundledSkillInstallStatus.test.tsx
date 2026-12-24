// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { BundledSkillInstallResult } from '../../../../../shared/skills/bundled/bundled-skill-plan'
import { summarizeBundledSkillOutcomes } from '../../../../../shared/skills/bundled/bundled-skill-summary'
import { BundledSkillInstallStatus } from './BundledSkillInstallStatus'

afterEach(cleanup)

function doneInstall(result: BundledSkillInstallResult) {
  return {
    state: {
      kind: 'done' as const,
      result,
      summary: summarizeBundledSkillOutcomes(result)
    },
    retry: () => {}
  }
}

it('keeps Retry after a finished install whose shared copy succeeded and an agent link failed', () => {
  const result: BundledSkillInstallResult = {
    scope: 'global',
    skills: [
      {
        name: 'sunshine-orchestration',
        status: 'ran',
        ops: [
          {
            path: '/Users/sam/.agents/skills/sunshine-orchestration',
            kind: 'write',
            status: 'done'
          },
          {
            path: '/Users/sam/.claude/skills/sunshine-orchestration',
            kind: 'link',
            status: 'failed',
            error: 'EACCES'
          }
        ]
      }
    ]
  }
  render(<BundledSkillInstallStatus install={doneInstall(result)} hideSuccessfulResultLine />)
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  expect(screen.getByText('Needs attention')).toBeTruthy()
})

it('keeps the backup path when a successful replace hides the duplicate Installed line', () => {
  const backup = '/Users/sam/.agents/.orca-skill-backups/sunshine-orchestration-2026-12-24'
  const result: BundledSkillInstallResult = {
    scope: 'global',
    skills: [
      {
        name: 'sunshine-orchestration',
        status: 'ran',
        ops: [
          {
            path: '/Users/sam/.agents/skills/sunshine-orchestration',
            kind: 'replace',
            status: 'done',
            backupPath: backup
          }
        ]
      }
    ]
  }
  render(<BundledSkillInstallStatus install={doneInstall(result)} hideSuccessfulResultLine />)
  expect(screen.getByText(backup)).toBeTruthy()
  expect(screen.queryByText('Updated')).toBeNull()
})

it('keeps Needs attention after a successful restore that still leaves an old copy', () => {
  const result: BundledSkillInstallResult = {
    scope: 'global',
    skills: [
      {
        name: 'sunshine-orchestration',
        status: 'ran',
        ops: [
          {
            path: '/Users/sam/.agents/skills/sunshine-orchestration',
            kind: 'restore',
            status: 'done'
          }
        ]
      }
    ]
  }
  const install = doneInstall(result)
  expect(install.state.summary.ok).toBe(true)
  expect(install.state.summary.skills[0]?.text).toBe('Needs attention')
  render(<BundledSkillInstallStatus install={install} hideSuccessfulResultLine />)
  expect(screen.getByText('Needs attention')).toBeTruthy()
})

it('keeps the skipped location when a write succeeds and an edited agent copy is left', () => {
  const result: BundledSkillInstallResult = {
    scope: 'global',
    skills: [
      {
        name: 'sunshine-orchestration',
        status: 'ran',
        ops: [
          {
            path: '/Users/sam/.agents/skills/sunshine-orchestration',
            kind: 'write',
            status: 'done'
          },
          {
            path: '/Users/sam/.claude/skills/sunshine-orchestration',
            kind: 'leave',
            status: 'done',
            reason: 'edited'
          }
        ]
      }
    ]
  }
  const install = doneInstall(result)
  expect(install.state.summary.ok).toBe(true)
  expect(install.state.summary.leftAloneCount).toBe(1)
  render(<BundledSkillInstallStatus install={install} hideSuccessfulResultLine />)
  expect(screen.getByText(/Update skipped/)).toBeTruthy()
})
