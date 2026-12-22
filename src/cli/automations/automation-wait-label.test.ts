import { describe, expect, it } from 'vitest'
import { parseAutomationEventTrigger } from './automation-event-trigger-spec'
import { englishTranslate } from '../../shared/i18n/english-translate'
import { automationWaitLabel } from '../../shared/automations/automation-wait-label'

// Older saved watches may still appear in the project history.
function watchPr(flags: Record<string, string>) {
  const target = flags.pr.replace(/^https:\/\/github\.com\//, '').replace('/pull/', '#')
  return {
    name: flags.name ?? `PR ${target}`,
    on: [{ source: 'github', event: 'ci_finished', subject: target.toLowerCase() }]
  }
}

describe('automationWaitLabel', () => {
  it('words a PR watch at its default name by the PR it watches, keeping the stored name', () => {
    const watch = watchPr({ pr: 'https://github.com/stablyai/orca/pull/48061' })
    expect(watch.name).toBe('PR stablyai/orca#48061')
    expect(automationWaitLabel(watch, englishTranslate)).toBe('Watching PR #48061')
    expect(automationWaitLabel(watch, englishTranslate, 'activity')).toBe('on PR #48061')
    const cased = watchPr({ pr: 'https://github.com/StablyAI/Orca/pull/7' })
    expect(automationWaitLabel(cased, englishTranslate)).toBe('Watching PR #7')
  })

  it('keeps a name the watch was given, and any other automation or bare name as stored', () => {
    expect(
      automationWaitLabel(
        watchPr({ pr: 'stablyai/orca#1', name: 'Light recheck' }),
        englishTranslate
      )
    ).toBe('Light recheck')
    expect(
      automationWaitLabel(
        { name: 'PR stablyai/orca#1', on: [parseAutomationEventTrigger('slack.mentioned')] },
        englishTranslate
      )
    ).toBe('PR stablyai/orca#1')
    expect(automationWaitLabel({ name: 'PR stablyai/orca#1' }, englishTranslate)).toBe(
      'PR stablyai/orca#1'
    )
  })
})
