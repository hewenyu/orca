import { resolve } from 'node:path'
import { build, type Plugin } from 'vite'
import { verifySandboxPreloadImports } from '../scripts/desktop-build/output-contracts/sandbox-preload-imports.mjs'
type BundledScript = { code: string; moduleIds: string[] }

const SANDBOXED_MINIFY: 'oxc' | false = process.env.ORCA_UNMINIFIED_MAIN === '1' ? false : 'oxc'

// Keep ASCII escapes so V8 stores preload scripts as one-byte strings in every renderer.
export const ONE_BYTE_UNMINIFIED_OUTPUT = {
  charset: 'ascii',
  comments: { legal: true, annotation: true, jsdoc: false }
} as const

const GUEST_PRELOADS = [
  { entry: 'src/preload/doc-preview-link.ts', fileName: 'doc-preview-link-preload.js' },
  { entry: 'src/preload/plugin-frame-guest.ts', fileName: 'plugin-frame-guest-preload.js' }
]

// Sandboxed document and plugin guests cannot load shared chunks.
async function bundleScript(entry: string, fileName: string): Promise<BundledScript> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: SANDBOXED_MINIFY,
      target: 'es2022',
      lib: {
        entry: resolve(entry),
        formats: ['cjs'],
        name: 'yuebanGuest',
        fileName: () => fileName
      },
      rollupOptions: { external: ['electron'], output: ONE_BYTE_UNMINIFIED_OUTPUT }
    }
  })
  for (const output of Array.isArray(result) ? result : [result]) {
    if (!('output' in output)) {
      continue
    }
    for (const chunk of output.output) {
      if (chunk.type === 'chunk' && chunk.isEntry) {
        await verifySandboxPreloadImports(chunk.code)
        return { code: chunk.code, moduleIds: chunk.moduleIds }
      }
    }
  }
  throw new Error(`The ${fileName} build produced no script`)
}

export function createSandboxedScriptBundlesPlugin(): Plugin {
  return {
    name: 'yueban-sandboxed-script-bundles',
    async buildStart() {
      const results = await Promise.all(
        GUEST_PRELOADS.map((script) => {
          return bundleScript(script.entry, script.fileName).then((bundled) => ({
            fileName: script.fileName,
            bundled
          }))
        })
      )
      for (const { fileName, bundled } of results) {
        for (const id of bundled.moduleIds) {
          this.addWatchFile(id)
        }
        this.emitFile({ type: 'asset', fileName, source: bundled.code })
      }
    }
  }
}
