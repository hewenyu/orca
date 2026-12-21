import { ArrowDown, ArrowUp, Check, Circle, CircleDot, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Step, Team } from '../../../../shared/director/team'
import type { DirectorRunView } from '../../../../shared/director/contract'
import { Choice, Field, Tool } from './Controls'

export function WorkflowEditor({ team, change }: { team: Team; change: (team: Team) => void }) {
  const t = useTranslate()
  const workers = team.slots.filter((slot) => slot.id !== team.directorId)
  const { steps } = team
  function add() {
    const step = {
      id: createNonSecureContextUuid(),
      workerId: workers[0].id,
      task: '',
      acceptance: ''
    }
    change({ ...team, steps: [...steps, step] })
  }
  function update(id: string, patch: Partial<Step>) {
    change({ ...team, steps: steps.map((step) => (step.id === id ? { ...step, ...patch } : step)) })
  }
  function move(index: number, offset: number) {
    const reordered = [...steps]
    const [step] = reordered.splice(index, 1)
    reordered.splice(index + offset, 0, step)
    change({ ...team, steps: reordered })
  }
  return (
    <div className="flex flex-col gap-4">
      <Field label={t('director.brief', 'Team roles and working agreement')}>
        <Textarea
          value={team.brief}
          onChange={(e) => change({ ...team, brief: e.target.value })}
          maxLength={16000}
        />
      </Field>
      {steps.map((step, i) => (
        <section key={step.id} className="flex flex-col gap-2 border-t pt-3">
          <div className="flex items-center gap-1">
            <span className="me-auto text-xs font-semibold">
              {t('director.step', 'Step {{index}}', { index: i + 1 })}
            </span>
            <Tool label={t('director.up', 'Move up')} disabled={!i} onClick={() => move(i, -1)}>
              <ArrowUp />
            </Tool>
            <Tool
              label={t('director.down', 'Move down')}
              disabled={i === steps.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </Tool>
            <Tool
              label={t('director.deleteStep', 'Remove step')}
              onClick={() => change({ ...team, steps: steps.filter((s) => s.id !== step.id) })}
            >
              <Trash2 />
            </Tool>
          </div>
          <Choice
            label={t('director.chooseWorker', 'Choose a worker')}
            options={workers}
            value={step.workerId}
            onChange={(workerId) => update(step.id, { workerId })}
          />
          <Field label={t('director.task', 'Assignment')}>
            <Textarea
              value={step.task}
              maxLength={4000}
              onChange={(e) => update(step.id, { task: e.target.value })}
            />
          </Field>
          <Field label={t('director.acceptance', 'Director review criteria')}>
            <Textarea
              value={step.acceptance}
              maxLength={4000}
              onChange={(e) => update(step.id, { acceptance: e.target.value })}
            />
          </Field>
        </section>
      ))}
      <Button
        variant="outline"
        size="sm"
        disabled={!workers.length || steps.length >= 128}
        onClick={add}
      >
        <Plus />
        {t('director.addStep', 'Add step')}
      </Button>
      {!workers.length ? (
        <p className="text-xs text-muted-foreground">
          {t('director.needWorker', 'Add a worker slot to create a workflow.')}
        </p>
      ) : null}
    </div>
  )
}

export function WorkflowProgress({ team, run }: { team: Team; run?: DirectorRunView }) {
  const t = useTranslate()
  const current = run?.mode === 'dev' ? run : undefined
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-sm font-semibold">{t('director.workflow', 'Workflow')}</h3>
      {team.brief ? (
        <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{team.brief}</p>
      ) : null}
      <ol className="flex flex-col">
        {team.steps.map((step, index) => {
          const accepted = current?.accepted.includes(step.id)
          const active = current?.stepId === step.id && current.workerId === step.workerId
          const Icon = accepted ? Check : active ? CircleDot : Circle
          return (
            <li key={step.id} className="flex gap-3">
              <div className="flex flex-col items-center gap-1 text-muted-foreground">
                <Icon className="mt-0.5 size-4" />
                {index < team.steps.length - 1 ? (
                  <div className="mb-1 w-px flex-1 bg-border" />
                ) : null}
              </div>
              <div className="min-w-0 flex-1 space-y-1 pb-5 [overflow-wrap:anywhere]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">
                    {team.slots.find((s) => s.id === step.workerId)?.name}
                  </span>
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    {accepted
                      ? t('director.accepted', 'Accepted')
                      : t('director.step', 'Step {{index}}', { index: index + 1 })}
                  </span>
                </div>
                <p className="text-sm whitespace-pre-wrap">{step.task}</p>
                <p className="text-xs leading-5 whitespace-pre-wrap text-muted-foreground">
                  {step.acceptance}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
