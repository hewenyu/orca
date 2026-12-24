import type { Rollup } from 'vite'
import { normalizeModulePath } from './main-chunk-entry-groups'

const DOC_PREVIEW_MODULE_SUFFIXES = ['/src/main/document-preview/doc-preview-protocol.ts'] as const

export function assertBrowserHubOutOfPreWhenReady(
  preWhenReadyChunks: readonly Rollup.OutputChunk[]
): void {
  for (const chunk of preWhenReadyChunks) {
    const hub = Object.keys(chunk.modules)
      .map(normalizeModulePath)
      .find((id) => DOC_PREVIEW_MODULE_SUFFIXES.some((suffix) => id.endsWith(suffix)))
    if (hub) {
      throw new Error(
        `[main-chunk-budget-guard] "src/${hub.split('/src/').pop()}" entered the synchronous ` +
          `startup closure via "${chunk.fileName}". Reach it through a dynamic import.`
      )
    }
  }
}
