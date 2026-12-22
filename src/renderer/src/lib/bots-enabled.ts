import type { AppState } from '@/store/types'

// A saved workspace can refer to hosted bots even though local projects only use agent slots.
export function selectBotsEnabled(_state: Pick<AppState, 'settings'>): boolean {
  return false
}
