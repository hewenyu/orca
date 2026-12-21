import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import {
  REPO_ORCHESTRATION_DIR,
  REPO_ORCHESTRATION_FILENAME,
  parseRepoOrchestrationConfig,
  type RepoOrchestrationConfig
} from '../../shared/personal/repo-orchestration-config'

export function normalizeRepoPath(repoPath: string): string {
  const resolved = resolve(repoPath)
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new Error(`Target repository directory does not exist: ${resolved}`)
  }
  return resolved
}

export function resolveRepoOrchestrationConfigPath(repoPath: string): string {
  return join(repoPath, REPO_ORCHESTRATION_DIR, REPO_ORCHESTRATION_FILENAME)
}

export function readRepoConfigFromDisk(repoPath: string): {
  configPath: string
  config: RepoOrchestrationConfig | null
  parseError: string | null
} {
  const configPath = resolveRepoOrchestrationConfigPath(repoPath)
  if (!existsSync(configPath)) {
    return { configPath, config: null, parseError: null }
  }
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8'))
    return { configPath, config: parseRepoOrchestrationConfig(raw), parseError: null }
  } catch (error) {
    return {
      configPath,
      config: null,
      parseError: error instanceof Error ? error.message : String(error)
    }
  }
}

export function writeRepoConfigToDisk(repoPath: string, config: RepoOrchestrationConfig): string {
  const configPath = resolveRepoOrchestrationConfigPath(repoPath)
  mkdirSync(join(repoPath, REPO_ORCHESTRATION_DIR), { recursive: true })
  writeFileAtomically(configPath, `${JSON.stringify(config, null, 2)}\n`)
  return configPath
}
