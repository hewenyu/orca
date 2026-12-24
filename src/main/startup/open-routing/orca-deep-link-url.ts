import { PERSONAL_PHASE1_SURFACES } from '../../../shared/personal/phase1-surface-policy'
import { isPluginInstallLinkArgument } from '../../../shared/plugins/catalog/plugin-install-link'
import { parseSkillShareId } from '../../../shared/skills/sharing/skill-share-link'

/** macOS open-url: claim only links Sunshine routes, so other schemes keep their default handling. */
export function isRoutedOrcaDeepLink(url: string): boolean {
  return (
    (PERSONAL_PHASE1_SURFACES.orcaCloudAccount && parseSkillShareId(url) !== null) ||
    (PERSONAL_PHASE1_SURFACES.plugins && isPluginInstallLinkArgument(url))
  )
}
