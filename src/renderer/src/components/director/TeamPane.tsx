import { useState } from 'react'
import { Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { TEAM_PATH } from '../../../../shared/director/team'
import type { DirectorMode, DirectorView, TeamSettings } from '../../../../shared/director/contract'
import { SlotsEditor } from './SlotsEditor'
import { WorkflowEditor, WorkflowProgress } from './Workflow'

type Props = {
  mode: DirectorMode
  view: DirectorView
  draft: TeamSettings | null
  busy: boolean
  change: (draft: TeamSettings | null) => void
  save: () => void
}

function validate(value: TeamSettings, view: DirectorView, t: Translate) {
  if (value.revision !== view.revision) {
    return t('director.conflict', 'The file changed. Discard this draft to load the new version.')
  }
  if (value.team.slots.some((s) => !s.name.trim())) {
    return t('director.emptyName', 'Give each slot a name.')
  }
  if (
    value.team.steps.some((step) => !step.workerId || !step.task.trim() || !step.acceptance.trim())
  ) {
    return t(
      'director.incomplete',
      'Choose a worker and complete the assignment and review criteria for each step.'
    )
  }
  return null
}

export function TeamPane({ mode, view, draft, busy, change, save }: Props) {
  const [section, setSection] = useState('slots')
  const t = useTranslate()
  const value = draft ?? view
  const error = validate(value, view, t)
  if (mode === 'dev') {
    return (
      <div className="scrollbar-sleek h-full overflow-y-auto p-5">
        {view.saved && view.team.steps.length ? (
          <WorkflowProgress team={view.team} run={view.run} />
        ) : (
          <p className="text-sm">
            {t('director.needPlan', 'Save a workflow in Create mode before starting development.')}
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-4 pt-4">
        <Tabs value={section} onValueChange={setSection}>
          <TabsList size="segmented" className="w-full">
            <TabsTrigger value="slots">
              {t('director.slots', 'Slots')} · {value.team.slots.length}
            </TabsTrigger>
            <TabsTrigger value="workflow">
              {t('director.workflow', 'Workflow')} · {value.team.steps.length}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div key={section} className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto p-4">
        <fieldset disabled={busy} className="min-w-0">
          {section === 'slots' ? (
            <SlotsEditor value={value} change={change} />
          ) : (
            <WorkflowEditor team={value.team} change={(team) => change({ ...value, team })} />
          )}
        </fieldset>
      </div>
      <div className="space-y-2 border-t p-4">
        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="me-auto font-mono text-2xs text-muted-foreground">{TEAM_PATH}</span>
          {draft ? (
            <Button size="xs" variant="ghost" onClick={() => change(null)} disabled={busy}>
              {t('director.discard', 'Discard')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={draft || !view.saved ? 'default' : 'outline'}
            disabled={busy || Boolean(error || view.configError) || (view.saved && !draft)}
            onClick={save}
          >
            <Save />
            {view.saved && !draft ? t('director.saved', 'Saved') : t('director.save', 'Save')}
          </Button>
        </div>
      </div>
    </div>
  )
}
