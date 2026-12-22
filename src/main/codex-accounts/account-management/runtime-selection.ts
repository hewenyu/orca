import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type {
  CodexManagedAccount,
  CodexManagedAccountRuntimeSelection
} from '../../../shared/agent-accounts/managed-account-types'
// Share lane keys so renderer switch guards agree with launch routing.
import {
  getWslSelectionKey,
  normalizeCodexAccountSelectionTarget,
  type CodexAccountSelectionTarget
} from '../../../shared/agent-accounts/codex/codex-selection-lane'

export type CodexAccountSelectionSettings = Partial<
  Pick<GlobalSettings, 'activeCodexManagedAccountId' | 'activeCodexManagedAccountIdsByRuntime'>
>

export function normalizeCodexRuntimeSelection(
  settings: CodexAccountSelectionSettings
): CodexManagedAccountRuntimeSelection {
  return {
    host:
      settings.activeCodexManagedAccountIdsByRuntime?.host ??
      settings.activeCodexManagedAccountId ??
      null,
    wsl: { ...settings.activeCodexManagedAccountIdsByRuntime?.wsl }
  }
}

export function getSelectedCodexAccountIdForTarget(
  settings: CodexAccountSelectionSettings,
  target?: CodexAccountSelectionTarget | null
): string | null {
  const selection = normalizeCodexRuntimeSelection(settings)
  const normalizedTarget = normalizeCodexAccountSelectionTarget(target)
  if (normalizedTarget.runtime === 'host') {
    return selection.host
  }
  if (normalizedTarget.wslDistro) {
    return selection.wsl[getWslSelectionKey(normalizedTarget.wslDistro)] ?? null
  }
  const selectedIds = Array.from(new Set(Object.values(selection.wsl).filter(Boolean)))
  return (
    selection.wsl[getWslSelectionKey(null)] ?? (selectedIds.length === 1 ? selectedIds[0] : null)
  )
}

export function getCodexSelectionTargetForAccount(
  account: CodexManagedAccount
): CodexAccountSelectionTarget {
  if (account.managedHomeRuntime === 'wsl') {
    return { runtime: 'wsl', wslDistro: account.wslDistro ?? null }
  }
  return { runtime: 'host' }
}
