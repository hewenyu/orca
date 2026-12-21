import { getManagedAccountInlineLabel } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { translate } from '@/i18n/i18n'
import {
  getCodexAccountDisplayLabel,
  normalizeCodexAccountEmail
} from '../../../../../../shared/agent-accounts/codex-account-display-label'

export function resolveCodexRestartPromptAccountLabel(
  accounts: readonly {
    id: string
    email: string
    displayName?: string
    workspaceLabel?: string | null
  }[],
  accountId: string | null | undefined
): string {
  if (accountId == null) {
    return translate('auto.lib.codex.session.restart.4bd4a3a9c7', 'System default')
  }
  const account = accounts.find((entry) => entry.id === accountId)
  if (!account) {
    return translate('auto.lib.codex.session.restart.9f0b1c2d3e', 'Codex account')
  }
  const email = normalizeCodexAccountEmail(account.email)
  const sharesEmail = accounts.some(
    (entry) => entry.id !== account.id && normalizeCodexAccountEmail(entry.email) === email
  )
  return sharesEmail
    ? getCodexAccountDisplayLabel(account, accounts)
    : getManagedAccountInlineLabel(account)
}
