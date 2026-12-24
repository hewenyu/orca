import { useEffect } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

export function usePendingSkillsShareRoutes({
  onOpenSharedView,
  onOpenInstallLink
}: {
  onOpenSharedView: () => void
  onOpenInstallLink: (link: string) => void
}): void {
  const pendingSkillShareId = useAppStoreKey('pendingSkillShareId')
  const clearPendingSkillShare = appStoreActions.clearPendingSkillShare
  const pendingSkillsSharedView = useAppStoreKey('pendingSkillsSharedView')
  const clearPendingSkillsSharedView = appStoreActions.clearPendingSkillsSharedView

  useEffect(() => {
    if (pendingSkillsSharedView) {
      if (PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
        onOpenSharedView()
      }
      clearPendingSkillsSharedView()
    }
    if (pendingSkillShareId) {
      if (PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
        onOpenInstallLink(`https://app.orca.dev/skills/share/${pendingSkillShareId}`)
      }
      clearPendingSkillShare()
    }
  }, [
    clearPendingSkillShare,
    clearPendingSkillsSharedView,
    onOpenInstallLink,
    onOpenSharedView,
    pendingSkillShareId,
    pendingSkillsSharedView
  ])
}
