import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { BrowserWorkspace as BrowserWorkspaceState } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import { getBrowserPagesForWorkspace } from './browser-pane-page-selection'
import type { BrowserChromeShortcutScope } from '../describe-page/browser-page-types'
import { WorkspaceDocPagePane } from '../workspace-doc/workspace-doc-page-pane'
import { DeferredBrowserContent } from './DeferredBrowserContent'

export default function BrowserPane({
  browserTab,
  isActive,
  isWorktreeActive = true,
  chromeShortcutScope
}: {
  browserTab: BrowserWorkspaceState
  isActive: boolean
  isWorktreeActive?: boolean
  chromeShortcutScope?: BrowserChromeShortcutScope
}): React.JSX.Element {
  const resolvedChromeShortcutScope = chromeShortcutScope ?? (isActive ? 'focused' : 'inactive')
  const browserPages = useAppStoreKey('browserPagesByWorkspace', (pages) =>
    getBrowserPagesForWorkspace(pages, browserTab.id)
  )
  const documents = browserPages.filter((page) => page.docLocation)
  const active = documents.find((page) => page.id === browserTab.activePageId) ?? documents[0]

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      {documents.map((page) => (
        <DeferredBrowserContent
          key={page.id}
          retainMounted={isWorktreeActive}
          mountEligible={isActive && page.id === active?.id}
        >
          <WorkspaceDocPagePane
            page={page}
            isActive={isActive && page.id === active?.id}
            chromeShortcutScope={page.id === active?.id ? resolvedChromeShortcutScope : 'inactive'}
          />
        </DeferredBrowserContent>
      ))}
    </div>
  )
}
