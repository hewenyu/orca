import type React from 'react'
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import type { SkillUpdateRun } from '../../skills/freshness/skill-update-run-store'
import { updatedSkillsLabel } from '../../skills/freshness/skill-plan-op-copy'

export type AttentionUpdateId = 'skills'

/** One pending update as a popover row; the pill counts these and opens them with their own actions. */
export type AttentionUpdateNotice = Readonly<{
  id: AttentionUpdateId
  icon: React.ReactNode
  name: string
  status: string
  tooltip: string
  /** Failed or waiting on the person, so the pill's dot shows. */
  attention: boolean
  count: number
}>

const ICON = 'size-3.5 shrink-0'

export function skillUpdateNotice(run: SkillUpdateRun, t: Translate): AttentionUpdateNotice | null {
  if (run.state === 'idle') {
    return null
  }
  const name = t('statusBar.attention.skills', 'Skills')
  if (run.state === 'running') {
    return {
      id: 'skills',
      name,
      icon: (
        <Loader2
          className={`${ICON} animate-spin text-muted-foreground motion-reduce:animate-none`}
        />
      ),
      status: t(
        'auto.components.status.bar.SkillUpdateStatusSegment.runningLabel',
        'Updating skills'
      ),
      tooltip:
        run.names.length === 1
          ? t(
              'auto.components.status.bar.SkillUpdateStatusSegment.runningOne',
              'Updating {{value0}}…',
              {
                value0: run.names[0]
              }
            )
          : t(
              'auto.components.status.bar.SkillUpdateStatusSegment.runningSkills',
              'Updating {{count}} skills…',
              {
                count: run.names.length,
                defaultValue_one: 'Updating {{count}} skill…'
              }
            ),
      attention: false,
      count: 1
    }
  }
  if (run.state === 'done' && run.summary.ok && !run.needsAttention) {
    return {
      id: 'skills',
      name,
      icon: <CheckCircle2 className={`${ICON} text-status-success`} />,
      status: t(
        'auto.components.status.bar.SkillUpdateStatusSegment.successLabel',
        'Skills updated'
      ),
      tooltip: updatedSkillsLabel(run.summary, t),
      attention: false,
      count: 1
    }
  }
  return {
    id: 'skills',
    name,
    icon: <AlertCircle className={`${ICON} text-status-warning-text`} />,
    status: t('auto.components.skills.skillPlanOpCopy.needsAttention', 'Needs attention'),
    tooltip: t(
      'auto.components.status.bar.SkillUpdateStatusSegment.attentionTooltip',
      'Some skill updates were skipped — click to see details'
    ),
    attention: true,
    count: 1
  }
}
