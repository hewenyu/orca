import type { BrowserSlice, BrowserSliceSet } from '../browser-slice-contract'
import {
  clearClientHostedBrowserCloseIntents,
  recordClientHostedBrowserCloseIntents
} from '@/runtime/browser/closing/client-hosted-browser-close-intents'

export function createBrowserHostActions(
  set: BrowserSliceSet
): Pick<
  BrowserSlice,
  'recordClientHostedBrowserCloseIntents' | 'clearClientHostedBrowserCloseIntents'
> {
  return {
    recordClientHostedBrowserCloseIntents: (closes) => {
      set((s) => {
        const next = recordClientHostedBrowserCloseIntents(
          s.clientHostedBrowserCloseIntentsByEnvironment,
          closes,
          Date.now()
        )
        return next ? { clientHostedBrowserCloseIntentsByEnvironment: next } : s
      })
    },

    clearClientHostedBrowserCloseIntents: (environmentId, browserPageIds) => {
      set((s) => {
        const next = clearClientHostedBrowserCloseIntents(
          s.clientHostedBrowserCloseIntentsByEnvironment,
          { environmentId, browserPageIds, now: Date.now() }
        )
        return next ? { clientHostedBrowserCloseIntentsByEnvironment: next } : s
      })
    }
  }
}
