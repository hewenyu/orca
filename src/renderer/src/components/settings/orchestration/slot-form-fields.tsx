import { useId, useState } from 'react'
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
  type AgentSlotLaunchConfig,
  type NormalizedAgentSlot,
  type PersonalHarnessId
} from '../../../../../shared/personal/agent-slots'
import {
  commitLocalizedSlotText,
  localizeSlotName,
  localizeSlotResponsibilities
} from './slot-display-i18n'
import { SlotEffortPicker, reconcileSlotEffortForModel } from './slot-effort-picker'
import { SlotModelPicker } from './slot-model-picker'
import { useHarnessModelCatalog } from './use-harness-model-catalog'

export function parseSlotExtraArgs(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .slice(0, 32)
    .map((token) => token.slice(0, 240))
}

export type SlotFormPatch = {
  name?: string
  harness?: PersonalHarnessId
  launchConfig?: AgentSlotLaunchConfig
  responsibilities?: string
}

type SlotFormFieldsProps = {
  slot: NormalizedAgentSlot
  disabled?: boolean
  onCommit: (patch: SlotFormPatch) => void
}

export function SlotFormFields({
  slot,
  disabled = false,
  onCommit
}: SlotFormFieldsProps): React.JSX.Element {
  const t = useTranslate()
  const baseId = useId()
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [extraArgsDraft, setExtraArgsDraft] = useState<string | null>(null)
  const [responsibilitiesDraft, setResponsibilitiesDraft] = useState<string | null>(null)
  const catalog = useHarnessModelCatalog(
    slot.harness,
    slot.launchConfig?.model?.trim() || undefined
  )

  const localizedName = localizeSlotName(slot.name, t)
  const localizedResponsibilities = localizeSlotResponsibilities(slot.responsibilities, t)
  const displayedName = nameDraft ?? localizedName
  const storedExtraArgs = slot.launchConfig?.extraArgs?.join(' ') ?? ''
  const displayedExtraArgs = extraArgsDraft ?? storedExtraArgs
  const displayedResponsibilities = responsibilitiesDraft ?? localizedResponsibilities

  const commitName = (raw: string): void => {
    setNameDraft(null)
    const next = commitLocalizedSlotText(raw, slot.name, localizedName)
    if (next === null) {
      return
    }
    const clamped = next.slice(0, 80)
    if (clamped && clamped !== slot.name) {
      onCommit({ name: clamped })
    }
  }

  const commitExtraArgs = (raw: string): void => {
    setExtraArgsDraft(null)
    const parsed = parseSlotExtraArgs(raw)
    const nextJoined = parsed.join(' ')
    if (nextJoined !== storedExtraArgs) {
      onCommit({
        launchConfig: {
          ...slot.launchConfig,
          extraArgs: parsed.length > 0 ? parsed : undefined
        }
      })
    }
  }

  const commitResponsibilities = (raw: string): void => {
    setResponsibilitiesDraft(null)
    const next = commitLocalizedSlotText(raw, slot.responsibilities, localizedResponsibilities)
    if (next === null) {
      return
    }
    const clamped = next.slice(0, 2000)
    if (clamped !== slot.responsibilities) {
      onCommit({ responsibilities: clamped })
    }
  }

  const handleHarnessChange = (nextHarness: PersonalHarnessId): void => {
    if (nextHarness === slot.harness) {
      return
    }
    onCommit({
      harness: nextHarness,
      launchConfig: {
        ...slot.launchConfig,
        model: undefined,
        modelLabel: undefined,
        effort: undefined
      }
    })
  }

  const responsibilitiesPlaceholder =
    slot.role === 'leader'
      ? t(
          'settings.personalOrchestration.slotForm.leaderResponsibilitiesPlaceholder',
          'Describe how the Leader clarifies requirements, breaks down tasks, dispatches work to frontline workers, and accepts deliverables…'
        )
      : t(
          'settings.personalOrchestration.slotForm.workerResponsibilitiesPlaceholder',
          'Describe this frontline worker’s specialty and delivery scope (e.g. frontend implementation, read-only code audit)…'
        )

  return (
    <div className="space-y-3">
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
            value={displayedName}
            placeholder={
              slot.role === 'leader'
                ? t(
                    'settings.personalOrchestration.slotForm.leaderNamePlaceholder',
                    'e.g. Project Leader'
                  )
                : t(
                    'settings.personalOrchestration.slotForm.workerNamePlaceholder',
                    'e.g. Full-Stack Developer'
                  )
            }
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={(event) => commitName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur()
              }
            }}
          />
        </div>

        <div className="space-y-1.5">
          <Label variant="settings" htmlFor={`${baseId}-harness`}>
            {t('settings.personalOrchestration.slotForm.harnessLabel', 'Harness')}
          </Label>
          <Select
            value={slot.harness}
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
            harness={slot.harness}
            value={slot.launchConfig?.model}
            savedModelLabel={slot.launchConfig?.modelLabel}
            disabled={disabled}
            catalog={catalog}
            onChange={(nextModel, nextModelLabel) =>
              onCommit({
                launchConfig: {
                  ...slot.launchConfig,
                  model: nextModel,
                  modelLabel: nextModel ? nextModelLabel : undefined,
                  effort: reconcileSlotEffortForModel({
                    harness: slot.harness,
                    nextModel,
                    currentEffort: slot.launchConfig?.effort,
                    liveModels: catalog.models
                  })
                }
              })
            }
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
            harness={slot.harness}
            model={slot.launchConfig?.model}
            value={slot.launchConfig?.effort}
            disabled={disabled}
            catalog={catalog}
            onChange={(nextEffort) =>
              onCommit({
                launchConfig: {
                  ...slot.launchConfig,
                  effort: nextEffort
                }
              })
            }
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
          value={displayedExtraArgs}
          placeholder={t(
            'settings.personalOrchestration.slotForm.extraArgsPlaceholder',
            'Space-separated, e.g. --verbose'
          )}
          onChange={(event) => setExtraArgsDraft(event.target.value)}
          onBlur={(event) => commitExtraArgs(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur()
            }
          }}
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
          value={displayedResponsibilities}
          placeholder={responsibilitiesPlaceholder}
          onChange={(event) => setResponsibilitiesDraft(event.target.value)}
          onBlur={(event) => commitResponsibilities(event.target.value)}
        />
      </div>
    </div>
  )
}
