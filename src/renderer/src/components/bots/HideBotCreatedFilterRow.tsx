import React from 'react'
import { Bot } from 'lucide-react'
import { FilterToggleRow } from '@/components/sidebar/worktree-list/controls/FilterToggleRow'
import { useTranslate } from '@/i18n/use-translate'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

/** Workspace options › Filters row for a bot's workspaces; only bots on this computer have them. */
export function HideBotCreatedFilterRow(): React.JSX.Element | null {
  if (!PERSONAL_PHASE1_SURFACES.bots) {
    return null
  }
  return <HideBotCreatedFilterRowInner />
}

function HideBotCreatedFilterRowInner(): React.JSX.Element | null {
  const t = useTranslate()
  const hide = useAppStoreKey('hideBotCreatedWorkspaces')
  const setHide = appStoreActions.setHideBotCreatedWorkspaces
  const botsEnabled = useBotsEnabled()
  const hasBots = useBots(botsEnabled).length > 0
  // Kept while off so the change stays reachable to undo.
  if (!hasBots && hide) {
    return null
  }
  return (
    <FilterToggleRow
      icon={<Bot className="size-3.5" />}
      label={t('bots.workspaces.hideBotWorkspaces', 'Hide bot workspaces')}
      ariaLabel={t(
        'bots.workspaces.hideBotWorkspacesAria',
        "List a bot's workspaces, made or taken over, only under the bot, not in their project"
      )}
      checked={hide}
      onChange={setHide}
    />
  )
}
