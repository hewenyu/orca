import { homedir } from 'node:os'
import { findGhosttyConfigPaths } from '../ghostty/discovery'
import { loadGhosttyConfig } from '../ghostty/load-config'
import { mapGhosttyToOrca } from '../ghostty/mapper'
import { findKittyConfigPaths } from '../kitty/discovery'
import { loadKittyConfig } from '../kitty/parser'
import { mapKittyToOrca } from '../kitty/mapper'

async function readSettings(source: 'ghostty' | 'kitty') {
  if (source === 'ghostty') {
    const { config, readPaths, firstError } = await loadGhosttyConfig(
      await findGhosttyConfigPaths()
    )
    if (!readPaths.length && firstError) {
      throw new Error(firstError)
    }
    return mapGhosttyToOrca(config).diff
  }
  const [path] = await findKittyConfigPaths()
  if (!path) {
    return undefined
  }
  const { config, readPaths, firstError } = await loadKittyConfig(path, homedir())
  if (!readPaths.length && firstError) {
    throw new Error(firstError)
  }
  return mapKittyToOrca(config, process.platform === 'darwin').diff
}

export async function terminalTypography(source: 'ghostty' | 'kitty') {
  const settings = await readSettings(source)
  return { family: settings?.terminalFontFamily, size: settings?.terminalFontSize }
}
