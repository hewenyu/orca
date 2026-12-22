import { useSubmitAttempt } from '@/components/ui/field-error'
import { useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { DialogCancel, DialogError } from '../../../ui/dialog-parts'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { PROJECT_ENV_NAME_RE } from './parse-dotenv-block'
import { ProjectSecretBindingFields } from './ProjectSecretBindingFields'

export type SecretBindingSaveInput = Parameters<typeof window.api.projects.setSecretBinding>[0]

type ProjectSecretBindingDialogProps = {
  open: boolean
  mode: 'create' | 'edit'
  projectId: string
  secretName?: string
  existingNames?: ReadonlySet<string>
  hostLabel: string
  hasExistingBinding: boolean
  onOpenChange: (open: boolean) => void
  onSave: (args: { name: string; binding: SecretBindingSaveInput | null }) => Promise<void>
}

export function ProjectSecretBindingDialog({
  open,
  mode,
  projectId,
  secretName: initialSecretName = '',
  existingNames,
  hostLabel,
  hasExistingBinding,
  onOpenChange,
  onSave
}: ProjectSecretBindingDialogProps): React.JSX.Element {
  const t = useTranslate()
  const isCreate = mode === 'create'

  const [nameInput, setNameInput] = useState(initialSecretName)
  const [nameError, setNameError] = useState<string | null>(null)
  const [primaryInput, setPrimaryInput] = useState('')
  const [revealValue, setRevealValue] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const primaryInputRef = useRef<HTMLInputElement>(null)

  const normalizedName = (isCreate ? nameInput : initialSecretName).trim().toUpperCase()

  const trimmedPrimary = primaryInput.trim()
  const isWhitespaceOnly = primaryInput.length > 0 && trimmedPrimary.length === 0
  const hasValue = trimmedPrimary.length > 0
  const allowEmptyValue = isCreate && primaryInput.length === 0
  const [attempted, setAttempted] = useSubmitAttempt(open)

  const handleSubmit = (event?: React.FormEvent): void => {
    event?.preventDefault()
    setAttempted(true)
    if (saving) {
      return
    }
    if (isCreate) {
      if (!normalizedName) {
        setNameError(t('forms.required', 'This field is required.'))
        return
      }
      if (!PROJECT_ENV_NAME_RE.test(normalizedName)) {
        setNameError(t('settings.project.env.invalidNameShort', 'Use A–Z, 0–9, and _'))
        return
      }
      if (existingNames?.has(normalizedName)) {
        setNameError(
          t('settings.project.secrets.duplicateName', '{{name}} already exists', {
            name: normalizedName
          })
        )
        return
      }
    }
    if (!hasValue && !allowEmptyValue) {
      return
    }

    setNameError(null)
    setSaving(true)
    setErrorText(null)

    const binding: SecretBindingSaveInput | null = !hasValue
      ? null
      : { projectId, name: normalizedName, kind: 'host-vault', literalValue: primaryInput }

    void onSave({ name: normalizedName, binding }).then(
      () => {
        setSaving(false)
      },
      (error) => {
        setSaving(false)
        setErrorText(readIpcErrorDetail(error) ?? String(error))
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent size="form" busy={saving}>
        <DialogHeader>
          <DialogTitle>
            {isCreate
              ? t('settings.project.secrets.addSecret', 'Add secret')
              : hasExistingBinding
                ? t('settings.project.secrets.editDialogTitle', 'Edit {{name}}', {
                    name: normalizedName
                  })
                : t('settings.project.secrets.setDialogTitle', 'Set {{name}}', {
                    name: normalizedName
                  })}
          </DialogTitle>
          <DialogDescription>
            {t('settings.project.secrets.savedOnHost', 'Saved on {{host}}', { host: hostLabel })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {isCreate ? (
            <div className="space-y-1.5">
              <Label htmlFor="secret-name-input" variant="dialog-field">
                {t('settings.project.secrets.nameLabel', 'Name')}
              </Label>
              <Input
                id="secret-name-input"
                value={nameInput}
                autoFocus
                disabled={saving}
                aria-invalid={Boolean(nameError)}
                aria-describedby={nameError ? 'secret-name-error' : undefined}
                onChange={(e) => {
                  setNameInput(e.target.value.toUpperCase())
                  if (nameError) {
                    setNameError(null)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !hasValue && primaryInputRef.current) {
                    e.preventDefault()
                    primaryInputRef.current.focus()
                  }
                }}
                placeholder={t('settings.project.secrets.addPlaceholder', 'DATABASE_URL')}
                variant="code"
              />
              {nameError ? (
                <p id="secret-name-error" role="alert" className="text-2xs text-destructive">
                  {nameError}
                </p>
              ) : null}
            </div>
          ) : null}

          <ProjectSecretBindingFields
            isCreate={isCreate}
            primaryInput={primaryInput}
            primaryInputRef={primaryInputRef}
            revealValue={revealValue}
            saving={saving}
            missing={attempted && !allowEmptyValue && !trimmedPrimary}
            isWhitespaceOnly={isWhitespaceOnly}
            onPrimaryInputChange={(next) => {
              setPrimaryInput(next)
              if (errorText) {
                setErrorText(null)
              }
            }}
            onToggleReveal={() => setRevealValue((prev) => !prev)}
          />

          {errorText ? <DialogError>{errorText}</DialogError> : null}

          <DialogFooter>
            <DialogCancel variant="ghost" />
            <Button type="submit" size="sm" disabled={saving}>
              {isCreate
                ? t('settings.project.secrets.addSecret', 'Add secret')
                : t('common.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
