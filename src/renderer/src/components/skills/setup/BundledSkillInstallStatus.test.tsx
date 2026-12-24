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
