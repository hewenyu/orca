import type { AutomationScheduleRefusalHints } from '../../shared/automations/scheduling/automation-schedule-refusal'

export const TRIGGER_REPEATS_NOTE =
  'For a single run, create a disabled schedule and use `orca automations run <id>`.'

export const TRIGGER_REFUSAL_HINTS: AutomationScheduleRefusalHints = {
  extraForms: 'hourly, daily, weekdays, weekly',
  oneTimeRun: TRIGGER_REPEATS_NOTE
}
