import { createContext, useContext } from 'react'

export type UsageLimitActions = {
  handOff?: () => void
  disabled: boolean
  /** Hand off is gathering the chat's context. */
  preparing: boolean
}

/** Exported for fixtures and tests; `NativeChatUsageLimitActionsProvider` is the only production writer. */
export const UsageLimitActionsContext = createContext<UsageLimitActions | null>(null)

export function useNativeChatUsageLimitActions(): UsageLimitActions | null {
  return useContext(UsageLimitActionsContext)
}
