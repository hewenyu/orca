import { useId, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import {
  PERSONAL_FIRST_BATCH_HARNESSES,
  PERSONAL_HARNESS_CATALOG,
  type AgentSlotInput,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'
import { SlotEffortPicker, reconcileSlotEffortForModel } from './slot-effort-picker'
import { SlotModelPicker } from './slot-model-picker'
import { parseSlotExtraArgs } from './slot-form-fields'
import { useHarnessModelCatalog } from './use-harness-model-catalog'

type AddWorkerInlineFormProps = {
  disabled?: boolean
  onAdd: (draft: Omit<AgentSlotInput, 'id' | 'role' | 'isDictator'>) => boolean
}

function AddWorkerInlineFormFields({
  disabled,
  onCancel,
  onAdd
}: {
  disabled: boolean
  onCancel: () => void
  onAdd: (draft: Omit<AgentSlotInput, 'id' | 'role' | 'isDictator'>) => boolean
}): React.JSX.Element {
  const t = useTranslate()
  const baseId = useId()
  const [name, setName] = useState('')
  const [harness, setHarness] = useState<PersonalHarnessId>('claude')
  const [model, setModel] = useState<string | undefined>(undefined)
  const [modelLabel, setModelLabel] = useState<string | undefined>(undefined)
  const [effort, setEffort] = useState<string | undefined>(undefined)
  const [extraArgsRaw, setExtraArgsRaw] = useState('')
  const [responsibilities, setResponsibilities] = useState('')
  const catalog = useHarnessModelCatalog(harness, model?.trim() || undefined)

  const handleHarnessChange = (nextHarness: PersonalHarnessId): void => {
    if (nextHarness === harness) {
      return
    }
    setModel(undefined)
    setModelLabel(undefined)
    setEffort(undefined)
    setHarness(nextHarness)
  }

  const handleSubmit = (): void => {
    const extraArgs = parseSlotExtraArgs(extraArgsRaw)
    const created = onAdd({
      name:
        name.trim() ||
        t('settings.personalOrchestration.addWorker.defaultName', '{{harness}} Frontline Worker', {
          harness: PERSONAL_HARNESS_CATALOG[harness].displayName
        }),
      harness,
      launchConfig: {
        ...(model ? { model } : {}),
        ...(model && modelLabel ? { modelLabel } : {}),
        ...(effort ? { effort } : {}),
        ...(extraArgs.length > 0 ? { extraArgs } : {})
      },
      responsibilities: responsibilities.trim().slice(0, 2000)
    })
    if (created) {
      onCancel()
    }
  }

  return (
    <div data-settings-row="" className="space-y-3 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">
          {t('settings.personalOrchestration.addWorker.heading', 'Add Frontline Worker')}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-name`}>
            {t('settings.personalOrchestration.slotForm.roleNameLabel', 'Role name')}
          </Label>
          <Input
            id={`${baseId}-name`}
            density="compact"
            disabled={disabled}
            maxLength={80}
            value={name}
            placeholder={t(
              'settings.personalOrchestration.addWorker.namePlaceholder',
              'e.g. Frontend Developer / Code Auditor'
            )}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-harness`}>
            {t('settings.personalOrchestration.slotForm.harnessLabel', 'Harness')}
          </Label>
          <Select
            value={harness}
            disabled={disabled}
            onValueChange={(value) => handleHarnessChange(value as PersonalHarnessId)}
          >
            <SelectTrigger id={`${baseId}-harness`} size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERSONAL_FIRST_BATCH_HARNESSES.map((harnessId) => (
                <SelectItem key={harnessId} value={harnessId}>
                  {PERSONAL_HARNESS_CATALOG[harnessId].displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-model`}>
            {t('settings.personalOrchestration.slotForm.modelLabel', 'Model (optional)')}
          </Label>
          <SlotModelPicker
            id={`${baseId}-model`}
            harness={harness}
            value={model}
            savedModelLabel={modelLabel}
            disabled={disabled}
            catalog={catalog}
            onChange={(nextModel, nextModelLabel) => {
              setModel(nextModel)
              setModelLabel(nextModel ? nextModelLabel : undefined)
              setEffort((currentEffort) =>
                reconcileSlotEffortForModel({
                  harness,
                  nextModel,
                  currentEffort,
                  liveModels: catalog.models
                })
              )
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-effort`}>
            {t(
              'settings.personalOrchestration.slotForm.effortLabel',
              'Reasoning effort (optional)'
            )}
          </Label>
          <SlotEffortPicker
            id={`${baseId}-effort`}
            harness={harness}
            model={model}
            value={effort}
            disabled={disabled}
            catalog={catalog}
            onChange={setEffort}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label variant="settings" htmlFor={`${baseId}-args`}>
          {t(
            'settings.personalOrchestration.slotForm.extraArgsLabel',
            'Extra launch args (optional)'
          )}
        </Label>
        <Input
          id={`${baseId}-args`}
          density="compact"
          variant="code"
          disabled={disabled}
          value={extraArgsRaw}
          placeholder={t(
            'settings.personalOrchestration.slotForm.extraArgsPlaceholder',
            'Space-separated, e.g. --verbose'
          )}
          onChange={(event) => setExtraArgsRaw(event.target.value)}
        />
      </div>

      <div className="space-y-1.5">
        <Label variant="settings" htmlFor={`${baseId}-responsibilities`}>
          {t(
            'settings.personalOrchestration.slotForm.responsibilitiesLabel',
            'Responsibilities & scope'
          )}
        </Label>
        <Textarea
          id={`${baseId}-responsibilities`}
          rows={2}
          maxLength={2000}
          disabled={disabled}
          className="min-h-14"
          value={responsibilities}
          placeholder={t(
            'settings.personalOrchestration.addWorker.responsibilitiesPlaceholder',
            'Describe the domains or deliverables this frontline worker specializes in…'
          )}
          onChange={(event) => setResponsibilities(event.target.value)}
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" size="toolbar" onClick={onCancel}>
          {t('settings.personalOrchestration.addWorker.cancel', 'Cancel')}
        </Button>
        <Button type="button" size="toolbar" disabled={disabled} onClick={handleSubmit}>
          <Plus className="size-3.5" />
          {t('settings.personalOrchestration.addWorker.confirm', 'Add Worker')}
        </Button>
      </div>
    </div>
  )
}

export function AddWorkerInlineForm({
  disabled = false,
  onAdd
}: AddWorkerInlineFormProps): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)

  if (!open) {
    return (
      <div
        data-settings-row=""
        className="flex flex-wrap items-center justify-between gap-3 py-2.5"
      >
        <p className="text-xs text-muted-foreground">
          {t(
            'settings.personalOrchestration.addWorker.collapsedHint',
            'Add as many frontline workers as needed; the Leader dispatches tasks based on their responsibilities.'
          )}
        </p>
        <Button
          type="button"
          variant="outline"
          size="toolbar"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <Plus className="size-3.5" />
          {t('settings.personalOrchestration.addWorker.openButton', 'Add Frontline Worker')}
        </Button>
      </div>
    )
  }

  return (
    <AddWorkerInlineFormFields disabled={disabled} onCancel={() => setOpen(false)} onAdd={onAdd} />
  )
}
