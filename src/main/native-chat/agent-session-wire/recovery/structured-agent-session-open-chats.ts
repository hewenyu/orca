type OpenChats = {
  listVisibleSessionIds(): string[]
  listBackgroundSessionIds(): string[]
  isSessionTabVisible(id: string): boolean
  isSessionInBackground(id: string): boolean
}

/** Chats still open: those with a tab, and tabless ones nobody closed (bot and worker chats). */
export const openChatIds = (store: OpenChats): string[] => [
  ...new Set([...store.listVisibleSessionIds(), ...store.listBackgroundSessionIds()])
]

export const isChatOpen = (store: OpenChats, id: string): boolean =>
  store.isSessionTabVisible(id) || store.isSessionInBackground(id)
