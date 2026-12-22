import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Opens Settings › AI Provider Accounts › Antigravity on the chat's host, where sign-in lives. */
export function openAntigravitySignInSettings(host: RuntimeClientTarget | undefined): void {
  if (!PERSONAL_PHASE1_SURFACES.aiProviderAccounts) {
    toast.info(
      translate(
        'accounts.antigravity.signInViaCliOnly',
        'AI Provider Account Management is disabled in Orca Personal. Sign in directly using the agy CLI.'
      )
    )
    return
  }
  const { openSettingsTarget, openSettingsPage } = useAppStore.getState()
  openSettingsTarget({
    pane: 'accounts',
    repoId: null,
    sectionId: 'accounts-antigravity',
    ...(host ? { hostScope: host, intent: 'native-accounts' as const } : {})
  })
  openSettingsPage()
}
