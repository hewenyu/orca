import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

// Retain the beta qualifier wherever public builds offer Relay.
export function MobileRelayBetaNotice({
  className
}: {
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    return null
  }
  return (
    <p className={cn('text-[11px] text-muted-foreground', className)}>
      {t('auto.components.settings.MobileRelayBetaNotice.notice', 'Sunshine Relay is in beta.')}
    </p>
  )
}
