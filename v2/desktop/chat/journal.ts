import { currentWindow } from 'nsh/desktop'
import type { RuntimeRpcClient } from '../runtime'
import { readJournal } from './read-journal'
export function journal(client: RuntimeRpcClient, sessionId: string) {
  const window = currentWindow()
  return readJournal(client, sessionId, {
    shown: () => {
      const state = window.state()
      return state ? state.visible && !state.minimized : true
    },
    subscribeShown: (listener) => window.on('modeChange', listener),
    subscribeRefresh: (refresh) =>
      window.on('focusChange', ({ focused }) => {
        if (focused) {
          refresh()
        }
      })
  })
}
