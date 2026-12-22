import type { JSX } from 'react'
import type { TopLevelView } from '../../../../shared/ui-chrome/ui-chrome-types'
import { AppRailIntroHost } from '../../components/app-rail/intro/AppRailIntroHost'
import { useMediaQuery } from '@/hooks/use-media-query'
import { NotificationCardStack } from '../../components/notifications/NotificationCardStack'
import { WorkspaceCleanupRunCard } from '../../components/workspace-cleanup/removal/run/WorkspaceCleanupRunCard'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { OverlayBoundary } from './app-root-surface-boundaries'
import { useAppStoreKey } from '@/store/use-app-store-keys'

/** The bottom-right notification stack and every card that shares it. */
export function AppNotificationCards({ activeView }: { activeView: TopLevelView }): JSX.Element {
  const mainWindow = isMainWindow()
  const compact = useMediaQuery('(max-width: 48rem), (max-height: 30rem)')
  const stackIntro = useAppStoreKey('appRailIntroStage', (stage) => compact && stage === 'intro')
  const intro = mainWindow ? (
    <OverlayBoundary boundaryId="overlay.app-rail-intro" resetKey={activeView}>
      <AppRailIntroHost stacked={stackIntro} />
    </OverlayBoundary>
  ) : null

  return (
    <>
      {!stackIntro ? intro : null}
      <NotificationCardStack>
        {stackIntro ? intro : null}
        <OverlayBoundary boundaryId="overlay.workspace-cleanup-run" resetKey={activeView}>
          <WorkspaceCleanupRunCard />
        </OverlayBoundary>
      </NotificationCardStack>
    </>
  )
}
