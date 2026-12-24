import { ExternalLink } from 'lucide-react'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserWorkspace } from '../../../../../shared/browser/workspaces/browser-workspace-types'

function getOpenableExternalUrl(url: string): string | null {
  const trimmed = url.trim()
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed
  }
  return null
}

export function BrowserTabOpenExternallyItem({
  tab,
  onOpen
}: {
  tab: BrowserWorkspace
  onOpen: (url: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const externalUrl = getOpenableExternalUrl(tab.url)
  return (
    <ContextMenuItem
      onSelect={() => {
        if (externalUrl) {
          onOpen(externalUrl)
        }
      }}
      disabled={!externalUrl}
    >
      <ExternalLink className="size-3.5" />
      {t('auto.components.tab.bar.BrowserTab.6e0bc8f3a8', 'Open in browser')}
    </ContextMenuItem>
  )
}
