#!/usr/bin/env node
// Windows uses a local hook relay and a read-only agy history reader inside WSL.
import { build } from 'esbuild'
import { WSL_AGY_HISTORY_READER_FILENAME } from '../../../../src/shared/remote-runtime/orcad-distribution/remote-bundle-artifacts.ts'
import { JSONC_PARSER_ESM_ALIAS } from '../../../build-plugins/jsonc-parser-esm.ts'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const __dirname = import.meta.dirname
const ROOT = join(__dirname, '../../..', '..')
// Why: lets a contract test build into a temp tree instead of clobbering a developer's out/relay.
const OUT_ROOT = process.env.ORCA_WSL_GUEST_OUT_ROOT ?? join(ROOT, 'out', 'relay')
const RELAY_VERSION = '0.1.0'

const outDir = join(OUT_ROOT, 'wsl')
// Why: the SSH relay's per-platform directories are gone; a stale one must not ship.
rmSync(OUT_ROOT, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const bundle = (entry, outfile, extra = {}) =>
  build({
    entryPoints: [join(ROOT, entry)],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    outfile: join(outDir, outfile),
    sourcemap: false,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    ...extra
  })

function stampVersion(bundleFile, versionFile) {
  const hash = createHash('sha256')
    .update(readFileSync(join(outDir, bundleFile)))
    .digest('hex')
    .slice(0, 12)
  writeFileSync(join(outDir, versionFile), `${RELAY_VERSION}+${hash}`)
}

await bundle('src/wsl-guest/wsl-agent-hook-relay.ts', 'wsl-agent-hook-relay.js', {
  alias: JSONC_PARSER_ESM_ALIAS
})
stampVersion('wsl-agent-hook-relay.js', '.version')
console.log(`Built WSL hook relay → ${outDir}/wsl-agent-hook-relay.js`)

await bundle(
  'src/main/ai-vault/scanners/antigravity/antigravity-summary-wsl-reader.ts',
  WSL_AGY_HISTORY_READER_FILENAME,
  { external: ['electron'] }
)
