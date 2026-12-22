import { useRef } from 'react'
import { ArrowLeft, ArrowRight, RefreshCw, X } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import {
  BrowserNavigationControlRow,
  type BrowserNavigationControls
} from './browser-navigation-control-row'
import {
  type BrowserChromeFoldStage,
  useBrowserChromeToolFold
} from './use-browser-chrome-tool-fold'

const BASE_FOLD_STAGES: readonly BrowserChromeFoldStage[] = ['forward', 'reload', 'back']

export type BrowserChromeOverflowMenuProps = {
  triggerRef: React.RefObject<HTMLButtonElement | null>
  /** Run after menu close without focus return; focusing the ⋯ trigger would immediately dismiss a new popover or dialog. */
  deferUntilClose: (action: () => void) => void
  onMenuCloseAutoFocus: (event: Event) => void
  /** Back, Forward, and Reload rows shown only while folded out of a narrow toolbar. */
  navigationItems: React.ReactNode
}

export function BrowserChromeToolbar({
  controls,
  addressSlot,
  reloadControl,
  reloadLabel,
  reloadShowsStop = false,
  includeReloadInOverflow = true,
  overflowMenu
}: {
  controls: BrowserNavigationControls
  addressSlot: React.ReactNode
  reloadControl?: React.ReactNode
  reloadLabel?: string
  reloadShowsStop?: boolean
  /** False for menus that already list Reload unconditionally (e.g., document previews). */
  includeReloadInOverflow?: boolean
  overflowMenu: (props: BrowserChromeOverflowMenuProps) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const rowRef = useRef<HTMLDivElement>(null)
  const overflowTriggerRef = useRef<HTMLButtonElement>(null)
  const folded = useBrowserChromeToolFold(rowRef, BASE_FOLD_STAGES)
  const backFolded = folded.has('back')
  const forwardFolded = folded.has('forward')
  const reloadFolded = folded.has('reload')
  const showFoldedReload = reloadFolded && includeReloadInOverflow
  const hasFoldedNavigation = backFolded || forwardFolded || showFoldedReload

  const afterMenuCloseRef = useRef<(() => void) | null>(null)
  const deferUntilClose = (action: () => void): void => {
    afterMenuCloseRef.current = action
  }
  const onMenuCloseAutoFocus = (event: Event): void => {
    const action = afterMenuCloseRef.current
    if (!action) {
      return
    }
    afterMenuCloseRef.current = null
    event.preventDefault()
    action()
  }

  const navigationItems = hasFoldedNavigation ? (
    <>
      {backFolded ? (
        <DropdownMenuItem disabled={!controls.canGoBack} onSelect={controls.goBack}>
          <ArrowLeft className="size-3.5" />
          {t('browser.navigation.back', 'Back')}
        </DropdownMenuItem>
      ) : null}
      {forwardFolded ? (
        <DropdownMenuItem disabled={!controls.canGoForward} onSelect={controls.goForward}>
          <ArrowRight className="size-3.5" />
          {t('browser.navigation.forward', 'Forward')}
        </DropdownMenuItem>
      ) : null}
      {showFoldedReload ? (
        <DropdownMenuItem onSelect={controls.reload}>
          {reloadShowsStop ? <X className="size-3.5" /> : <RefreshCw className="size-3.5" />}
          {reloadLabel ?? t('browser.navigation.reload', 'Reload')}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
    </>
  ) : null

  return (
    <BrowserNavigationControlRow
      rowRef={rowRef}
      controls={controls}
      addressSlot={addressSlot}
      reloadControl={reloadControl}
      reloadLabel={reloadLabel}
      reloadShowsStop={reloadShowsStop}
      hideBack={backFolded}
      hideForward={forwardFolded}
      hideReload={reloadFolded}
      showTourAnchors={false}
    >
      <span className="flex shrink-0 items-center">
        {overflowMenu({
          triggerRef: overflowTriggerRef,
          deferUntilClose,
          onMenuCloseAutoFocus,
          navigationItems
        })}
      </span>
    </BrowserNavigationControlRow>
  )
}
