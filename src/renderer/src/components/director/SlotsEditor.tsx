import { useState } from 'react'
import { ChevronRight, CopyPlus, Crown, Plus, Trash2, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { HARNESSES, launchFor, type Slot, type SlotLaunch } from '../../../../shared/director/team'
import type { TeamSettings } from '../../../../shared/director/contract'
import { Choice, Field, Tool } from './Controls'

const harnesses = HARNESSES.map((id) => ({
  id,
  name: id === 'claude' ? 'Claude Code' : id === 'agy' ? 'agy' : 'Codex'
}))

type Props = { value: TeamSettings; change: (next: TeamSettings) => void }

export function SlotsEditor({ value, change }: Props) {
  const t = useTranslate()
  const { team, launches } = value
  const [selected, setSelected] = useState(team.directorId)
  const slot = team.slots.find((s) => s.id === selected) ?? team.slots[0]
  const launch = launchFor(slot, launches)
  const otherLaunches = launches.filter((item) => item.slotId !== slot.id)
  const isLead = slot.id === team.directorId

  function update(patch: Partial<Slot>) {
    change({
      ...value,
      team: {
        ...team,
        slots: team.slots.map((s) => (s.id === slot.id ? { ...slot, ...patch } : s))
      },
      launches: patch.harness && patch.harness !== slot.harness ? otherLaunches : launches
    })
  }

  function configure(patch: Partial<SlotLaunch>) {
    change({ ...value, launches: [...otherLaunches, { ...launch, ...patch }] })
  }

  function add(copy: boolean) {
    const id = createNonSecureContextUuid()
    const harness = copy ? slot.harness : 'claude'
    const label = harnesses.find((choice) => choice.id === harness)?.name ?? harness
    const extra: Slot = {
      id,
      name: `${label} ${team.slots.length + 1}`,
      harness,
      preference: '',
      modelLabel: copy ? slot.modelLabel : ''
    }
    const cloned = copy && (launch.executable || launch.args.length)
    change({
      ...value,
      team: { ...team, slots: [...team.slots, extra] },
      launches: cloned ? [...launches, { ...launch, slotId: id, args: [...launch.args] }] : launches
    })
    setSelected(id)
  }

  function removeOrPromote(remove: boolean) {
    const steps = team.steps.map((step) =>
      step.workerId === slot.id ? { ...step, workerId: '' } : step
    )
    change({
      ...value,
      launches: remove ? otherLaunches : launches,
      team: {
        ...team,
        steps,
        slots: remove ? team.slots.filter((s) => s.id !== slot.id) : team.slots,
        directorId: remove ? team.directorId : slot.id
      }
    })
    if (remove) {
      setSelected(team.directorId)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        {team.slots.map((entry) => (
          <Button
            key={entry.id}
            variant={slot.id === entry.id ? 'secondary' : 'ghost-inset'}
            size="sm"
            aria-pressed={slot.id === entry.id}
            className="w-full justify-start"
            onClick={() => setSelected(entry.id)}
          >
            {entry.id === team.directorId ? (
              <Crown />
            ) : (
              <UserRound className="text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate text-start">
              {entry.name || entry.harness}
            </span>
            {entry.id === team.directorId ? (
              <Badge variant="compactOutline">{t('director.lead', 'Director')}</Badge>
            ) : (
              <span className="max-w-24 truncate font-mono text-2xs text-muted-foreground">
                {entry.modelLabel || entry.harness}
              </span>
            )}
          </Button>
        ))}
        <div className="mt-1 flex items-center justify-between">
          <Button
            size="xs"
            variant="ghost-inset"
            onClick={() => add(false)}
            disabled={team.slots.length >= 64}
          >
            <Plus />
            {t('director.addSlot', 'Add slot')}
          </Button>
          <Tool
            label={t('director.sameHarness', 'Add a role with the same harness and model')}
            onClick={() => add(true)}
            disabled={team.slots.length >= 64}
          >
            <CopyPlus />
          </Tool>
        </div>
      </div>
      <div className="flex flex-col gap-3 border-t pt-3" key={slot.id}>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('director.name', 'Slot name')}>
            <Input
              value={slot.name}
              aria-invalid={!slot.name.trim()}
              maxLength={80}
              onChange={(e) => update({ name: e.target.value })}
              className="h-8"
            />
          </Field>
          <Field label={t('director.harness', 'Harness')}>
            <Choice
              label={t('director.harness', 'Harness')}
              value={slot.harness}
              options={harnesses}
              onChange={(id) => {
                const harness = HARNESSES.find((h) => h === id)
                if (harness) {
                  update({ harness })
                }
              }}
            />
          </Field>
        </div>
        <Field label={t('director.model', 'Model label')}>
          <Input
            value={slot.modelLabel}
            maxLength={160}
            placeholder={t('director.labelOnly', 'Label only. Set the model in the CLI.')}
            onChange={(e) => update({ modelLabel: e.target.value })}
            className="h-8"
          />
        </Field>
        <Field label={t('director.preference', 'Your preferences')}>
          <Textarea
            value={slot.preference}
            maxLength={4000}
            onChange={(e) => update({ preference: e.target.value })}
            placeholder={t('director.noteHint', 'What do you want this slot to handle?')}
          />
        </Field>
        <Collapsible>
          <CollapsibleTrigger variant="summary" className="group justify-start">
            <ChevronRight className="size-3.5 group-data-[state=open]:rotate-90" />
            {t('director.launch', 'Local launch settings')}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="flex flex-col gap-2 pt-2">
              <Field label={t('director.path', 'Absolute executable path')}>
                <Input
                  placeholder={slot.harness}
                  value={launch.executable}
                  variant="code"
                  className="h-8"
                  onChange={(e) => configure({ executable: e.target.value })}
                />
              </Field>
              <Field label={t('director.args', 'Arguments · one per line')}>
                <Textarea
                  variant="code"
                  value={launch.args.join('\n')}
                  onChange={(e) => configure({ args: e.target.value.split('\n') })}
                />
              </Field>
              <p className="text-xs text-muted-foreground">
                {t('director.localHint', 'Only on this computer. Keep credentials in the harness.')}
              </p>
            </div>
          </CollapsibleContent>
        </Collapsible>
        {!isLead ? (
          <div className="flex items-center justify-between">
            <Button variant="outline" size="xs" onClick={() => removeOrPromote(false)}>
              <Crown />
              {t('director.promote', 'Make director')}
            </Button>
            <Tool
              label={t('director.removeSlot', 'Remove slot')}
              onClick={() => removeOrPromote(true)}
            >
              <Trash2 />
            </Tool>
          </div>
        ) : null}
      </div>
    </div>
  )
}
