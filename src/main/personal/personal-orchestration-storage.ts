import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { DEFAULT_AGENT_SLOTS, type AgentSlotInput } from '../../shared/personal/agent-slots'
import {
  REPO_ORCHESTRATION_DIR,
  REPO_ORCHESTRATION_FILENAME,
  parseRepoOrchestrationConfig,
  type RepoOrchestrationConfig
} from '../../shared/personal/repo-orchestration-config'

export function canonicalizeRepoPath(rawRepoPath: string): string {
  if (rawRepoPath.trim().length === 0) {
    return ''
  }
  const resolved = resolve(rawRepoPath)
  try {
    return realpathSync.native(resolved)
  } catch {
    return resolved
  }
}

export function normalizeRepoPath(repoPath: string): string {
  if (repoPath.trim().length === 0) {
    throw new Error('Target repository directory does not exist.')
  }
  const resolved = resolve(repoPath)
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new Error(`Target repository directory does not exist: ${resolved}`)
  }
  return canonicalizeRepoPath(resolved)
}

export function resolveRepoOrchestrationConfigPath(repoPath: string): string {
  return join(repoPath, REPO_ORCHESTRATION_DIR, REPO_ORCHESTRATION_FILENAME)
}

export function readRepoConfigFromDisk(
  repoPath: string,
  globalSlots: readonly AgentSlotInput[] = DEFAULT_AGENT_SLOTS
): {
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
    return { configPath, config: parseRepoOrchestrationConfig(raw, globalSlots), parseError: null }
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
  const onDisk: RepoOrchestrationConfig = {
    schemaVersion: config.schemaVersion,
    revision: config.revision,
    updatedAt: config.updatedAt,
    slots: config.slots,
    ...(config.workflow && config.workflow.length > 0 ? { workflow: config.workflow } : {})
  }
  writeFileAtomically(configPath, `${JSON.stringify(onDisk, null, 2)}\n`)
  return configPath
}

export function deleteRepoOrchestrationConfig(repoPath: string): boolean {
  const configPath = resolveRepoOrchestrationConfigPath(repoPath)
  if (!existsSync(configPath)) {
    return false
  }
  rmSync(configPath, { force: true })
  return true
}
