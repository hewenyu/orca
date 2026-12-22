import React, { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { BookOpen, ExternalLink, Keyboard, RotateCw } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { appStoreActions } from '@/store/actions'
import { useMountedRef } from '@/hooks/useMountedRef'
import { restartOrcaFromUi } from '@/lib/app-restart/restart-orca-from-ui'
import { openHelpLink } from './help-link-open'
import { PROJECT_GUIDE_URL } from '../../../../../shared/yueban'

export function HelpMenu({
  trigger,
  side,
  align
}: {
  trigger: React.ReactElement
  side: 'top' | 'right'
  align: 'start' | 'end'
}): React.JSX.Element {
  const t = useTranslate()
  const [restarting, setRestarting] = useState(false)
  const mountedRef = useMountedRef()
  const restart = (): void => {
    if (restarting) {
      return
    }
    setRestarting(true)
    restartOrcaFromUi(t, {
      canReport: () => mountedRef.current,
      onFailed: () => setRestarting(false)
    })
  }

  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side={side} sideOffset={side === 'top' ? 4 : 6}>
          {t('auto.components.sidebar.SidebarSettingsHelpMenu.2991a0106c', 'Help')}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side={side} align={align} sideOffset={8} className="w-52">
        <DropdownMenuItem
          onSelect={() => {
            appStoreActions.openSettingsTarget({ pane: 'shortcuts', repoId: null })
            appStoreActions.openSettingsPage()
          }}
        >
          <Keyboard className="size-3.5" />
          {t('auto.components.sidebar.SidebarSettingsHelpMenu.e565171a7c', 'Keyboard Shortcuts')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openHelpLink(PROJECT_GUIDE_URL)}>
          <BookOpen className="size-3.5" />
          {t('yueban.guide', 'Getting started')}
          <ExternalLink className="ml-auto size-3 text-muted-foreground" />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={restart} disabled={restarting}>
          <RotateCw className="size-3.5" />
          {t('yueban.restart', 'Restart Yueban IDE')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
