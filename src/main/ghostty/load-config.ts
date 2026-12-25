import { readConfigFile } from '../terminal-config-import/config-file-reader'
import { parseGhosttyConfig } from './parser'

export type GhosttyConfig = Record<string, string | string[]>

function asArray(value: string | string[] | undefined): string[] {
  if (value === undefined) {
    return []
  }
  return Array.isArray(value) ? value : [value]
}

function mergeParsedConfig(
  target: Record<string, string | string[]>,
  parsed: Record<string, string | string[]>
): void {
  for (const [key, value] of Object.entries(parsed)) {
    // Ghostty appends repeatable keys across config files instead of replacing them.
    if (key === 'palette' || key === 'font-family') {
      target[key] = [...asArray(target[key]), ...asArray(value)]
      continue
    }
    target[key] = value
  }
}

export async function loadGhosttyConfig(configPaths: string[]) {
  const config: GhosttyConfig = {}
  const readPaths: string[] = []
  let firstError: string | null = null
  for (const configPath of configPaths) {
    const read = await readConfigFile(configPath)
    if (!read.ok) {
      firstError ??= read.error
      continue
    }
    mergeParsedConfig(config, parseGhosttyConfig(read.content))
    readPaths.push(configPath)
  }
  return { config, readPaths, firstError }
}
