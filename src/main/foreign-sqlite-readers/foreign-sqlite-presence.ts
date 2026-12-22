import type { Stats } from 'node:fs'
import { lstat, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { readNodeFileWithinLimit } from '../../shared/file-content/node-bounded-file-reader'
import { readCodexConfiguredSqliteHome } from '../codex/configuration/toml/config-toml-shared-sqlite-home'

// Keep UNC (including WSL 9P) behind the worker's deadline and distro admission.
function isShare(path: string): boolean {
  return /^[\\/]{2}/.test(path)
}

function isMissingPath(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  )
}

async function absent(path: string): Promise<boolean> {
  try {
    await stat(path)
    return false
  } catch (error) {
    return isMissingPath(error)
  }
}

async function sqliteCompanionsAbsent(path: string): Promise<boolean> {
  return (await absent(`${path}-wal`)) && (await absent(`${path}-journal`)) && absent(`${path}-shm`)
}

export async function sqliteDatabaseAbsent(path: string): Promise<boolean> {
  return !isShare(path) && (await absent(path)) && sqliteCompanionsAbsent(path)
}

// Let recent config writes settle even on filesystems with coarse timestamps.
const STAMP_SETTLE_MS = 3_000

async function codexDatabaseDirectory(home: string, sqliteHomeEnv: string | null) {
  if (isShare(home)) {
    return null
  }
  let stamp: string | null = 'missing'
  let configured: string | null = null
  try {
    // Leave large configs and uncertain reads to the worker.
    const settledBefore = Date.now() - STAMP_SETTLE_MS
    const config = await readNodeFileWithinLimit(join(home, 'config.toml'), 64 * 1024, {
      regularFileOnly: true
    })
    stamp =
      Math.max(config.stats.mtimeMs, config.stats.ctimeMs) < settledBefore
        ? stampToken(config.stats)
        : null
    configured = readCodexConfiguredSqliteHome(config.buffer.toString('utf8'))
  } catch (error) {
    if (!isMissingPath(error)) {
      return null
    }
  }
  const directory = configured || sqliteHomeEnv?.trim() || home
  return isShare(directory) ? null : { directory, stamp }
}

export async function codexGoalsAbsent(
  home: string,
  sqliteHomeEnv: string | null
): Promise<boolean> {
  const resolved = await codexDatabaseDirectory(home, sqliteHomeEnv)
  return resolved !== null && sqliteDatabaseAbsent(join(resolved.directory, 'goals_1.sqlite'))
}

// A hint can only dispatch a fresh worker read, never select a database or prove absence.
const lastLocalIndex = new Map<string, { config: string; path: string }>()

export async function codexStateAbsent({
  codexHomePath,
  sqliteHomeEnv,
  countSessions
}: {
  codexHomePath: string
  sqliteHomeEnv: string | null
  countSessions?: boolean
}): Promise<boolean> {
  const hint = lastLocalIndex.get(codexHomePath)
  if (hint && !sqliteHomeEnv?.trim()) {
    const stamp = await statStamp(join(codexHomePath, 'config.toml'))
    if (
      (stamp === 'missing' ? 'missing' : stamp?.token) === hint.config &&
      (await lstat(hint.path).then(
        () => true,
        () => false
      ))
    ) {
      return false
    }
    lastLocalIndex.delete(codexHomePath)
  }
  const resolved = await codexDatabaseDirectory(codexHomePath, sqliteHomeEnv)
  if (!resolved) {
    return false
  }
  const { directory, stamp: config } = resolved
  try {
    const entries = await readdir(directory)
    const candidate = entries.find((name) =>
      /^state_\d+\.sqlite(?:-wal|-journal|-shm)?$/i.test(name)
    )
    if (candidate) {
      if (config !== null && directory === codexHomePath && !sqliteHomeEnv?.trim()) {
        if (lastLocalIndex.size >= 32) {
          lastLocalIndex.clear()
        }
        lastLocalIndex.set(codexHomePath, { config, path: join(directory, candidate) })
      }
      return false
    }
  } catch (error) {
    if (!isMissingPath(error)) {
      return false
    }
  }
  // Even without an index, a large sessions tree can require backfill. Only the worker counts it.
  return !countSessions || absent(join(codexHomePath, 'sessions'))
}

type StatStamp = { token: string } | 'missing' | null
function stampToken(info: Stats): string {
  return `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`
}

async function statStamp(path: string): Promise<StatStamp> {
  try {
    const info = await stat(path)
    return {
      token: stampToken(info)
    }
  } catch (error) {
    if (isMissingPath(error)) {
      return 'missing'
    }
    return null
  }
}
