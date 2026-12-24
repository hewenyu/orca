import type { ActivityBarItem } from './activity-bar-buttons'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

const BOT_ACTIVITY_TAB_IDS = new Set(['bot-activity', 'bot-connectors', 'bot-chats', 'bot-people'])

type RightSidebarActivityVisibilityState = {
  hasProjectOverview?: boolean
  isFolder: boolean
  isFolderWorkspace: boolean
  /** The workspace runs on an SSH host (directly or through its managed server) or a paired server. */
  hasRemoteHost: boolean
  /** The workspace is a bot's home, whose page keeps only its own panels. */
  isBot: boolean
  /** The workspace is a bot group's home: members' workers attach to each bot's own home, so its folder panels are always empty. */
  isGroupHome?: boolean
  /** The focused native chat has started orchestration workers, which the Activity panel lists. */
  hasChatWorkers?: boolean
}

export function getVisibleRightSidebarActivityItems(
  items: ActivityBarItem[],
  {
    hasProjectOverview = false,
    isFolder,
    isFolderWorkspace,
    hasRemoteHost,
    isBot,
    isGroupHome = false,
    hasChatWorkers = false
  }: RightSidebarActivityVisibilityState
): ActivityBarItem[] {
  const allowedItems = PERSONAL_PHASE1_SURFACES.bots
    ? items
    : items.filter((item) => !BOT_ACTIVITY_TAB_IDS.has(item.id))
  if (PERSONAL_PHASE1_SURFACES.bots && isGroupHome) {
    // A group's page keeps its Items; its folder panels are always empty.
    return allowedItems.filter((item) => item.botOnly)
  }
  if (PERSONAL_PHASE1_SURFACES.bots && isBot) {
    // A bot's own tabs lead; Files comes last.
    return [
      ...allowedItems.filter((item) => item.botOnly || item.botPageOnly),
      ...allowedItems.filter((item) => item.onBotPage)
    ]
  }
  return allowedItems.filter(
    (item) =>
      !item.botPageOnly &&
      (item.botOnly
        ? hasChatWorkers
        : (!item.gitOnly ||
            !isFolder ||
            ((isFolderWorkspace || hasProjectOverview) && item.id === 'source-control')) &&
          (!item.folderOnly || (isFolderWorkspace && !isGroupHome)) &&
          (!item.remoteHostOnly || hasRemoteHost))
  )
}
