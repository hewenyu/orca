import { useFieldError } from '@/components/ui/field-error'
import { Eye, EyeOff } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'

type ProjectSecretBindingFieldsProps = {
  isCreate: boolean
  primaryInput: string
  primaryInputRef: React.RefObject<HTMLInputElement | null>
  revealValue: boolean
  saving: boolean
  missing: boolean
  isWhitespaceOnly: boolean
  onPrimaryInputChange: (value: string) => void
  onToggleReveal: () => void
}

export function ProjectSecretBindingFields({
  isCreate,
  primaryInput,
  primaryInputRef,
  revealValue,
  saving,
  missing,
  isWhitespaceOnly,
  onPrimaryInputChange,
  onToggleReveal
}: ProjectSecretBindingFieldsProps): React.JSX.Element {
  const t = useTranslate()
  const required = useFieldError(missing && !isWhitespaceOnly)
  return (
    <div className="space-y-1.5">
      <Label htmlFor="secret-vault-value" variant="dialog-field">
        {isCreate
          ? t('settings.project.secrets.valueOptionalLabel', 'Value (optional)')
          : t('settings.project.secrets.sourceValue', 'Value')}
      </Label>
      <div className="relative flex items-center">
        <Input
          ref={primaryInputRef}
          id="secret-vault-value"
          type={revealValue ? 'text' : 'password'}
          value={primaryInput}
          autoFocus={!isCreate}
          disabled={saving}
          aria-invalid={isWhitespaceOnly}
          {...required.props}
          onChange={(e) => onPrimaryInputChange(e.target.value)}
          placeholder={t('settings.project.secrets.placeholderVaultShort', 'Paste secret value')}
          variant="code"
          adornment="trailing"
        />
        <Button
          type="button"
          size="icon-xs"
          variant="ghost-muted"
          className="absolute right-1.5"
          aria-label={
            revealValue
              ? t('settings.project.secrets.hideValue', 'Hide value')
              : t('settings.project.secrets.showValue', 'Show value')
          }
          onClick={onToggleReveal}
        >
          {revealValue ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        </Button>
      </div>
      {required.hint}
      {isWhitespaceOnly ? (
        <p className="text-2xs text-destructive">
          {t(
            'settings.project.secrets.whitespaceValueError',
            'Secret value cannot be only spaces.'
          )}
        </p>
      ) : null}
    </div>
  )
}
