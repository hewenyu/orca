import { memo } from 'react'
import { RightSidebar } from '@/components/right-sidebar/right-sidebar-preload'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { useShortcutLabel } from '../../lib/keyboard/useShortcutLabel'
import { appStoreActions } from '@/store/actions'

export const RightSidebarToggle = memo(function RightSidebarToggle(): React.JSX.Element {
  const t = useTranslate()
  const toggleRightSidebar = appStoreActions.toggleRightSidebar
  const rightSidebarShortcutLabel = useShortcutLabel('sidebar.right.toggle')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          className="sidebar-toggle relative mr-2"
          onClick={toggleRightSidebar}
          onPointerEnter={RightSidebar.preload}
          onFocus={RightSidebar.preload}
          {...keepPaneFocusPressProps}
          aria-label={t('auto.App.9e0b441a91', 'Toggle right sidebar')}
        >
          <SidebarToggleIcon side="right" size={16} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {t('auto.App.c184e056de', 'Toggle right sidebar ({{value0}})', {
          value0: rightSidebarShortcutLabel
        })}
      </TooltipContent>
    </Tooltip>
  )
})
