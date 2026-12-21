import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { renameWithWindowsRetry } from '../filesystem/windows-rename-retry'
import {
  initialTeam,
  launchesSchema,
  teamSchema,
  type SlotLaunch,
  type Team
} from '../../shared/director/team'
import type { TeamSettings } from '../../shared/director/contract'
import { sessionSchema, type Session } from './session'

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

async function inspect(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

async function read(path: string, maxBytes = 8 * 1024 * 1024): Promise<string | null> {
  const info = await inspect(path)
  if (!info) {
    return null
  }
  if (!info.isFile() || info.size > maxBytes) {
    throw new Error(`Expected a regular file up to ${maxBytes} bytes at ${path}`)
  }
  return readFile(path, 'utf8')
}

function serialize(value: unknown): string {
  const text = `${JSON.stringify(value, null, 2)}\n`
  if (Buffer.byteLength(text) > 8 * 1024 * 1024) {
    throw new Error('Configuration exceeds 8 MiB.')
  }
  return text
}

async function replaceFile(path: string, text: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, text, { mode: 0o600, flag: 'wx', flush: true })
    await renameWithWindowsRetry(temporary, path)
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined)
  }
}

export function assertRevision(expected: string, current: TeamSettings): void {
  if (expected !== current.revision) {
    throw new Error('The team changed. Reload it before saving or starting work.')
  }
}

export class DirectorFiles {
  private readonly teamPath: string
  private readonly launchesPath: string
  private readonly sessionPath: string

  constructor(
    readonly cwd: string,
    profile: string,
    private readonly chinese: boolean
  ) {
    this.teamPath = join(cwd, '.orca', 'team.json')
    const local = join(profile, 'director', digest(cwd))
    this.launchesPath = join(local, 'launches.json')
    this.sessionPath = join(local, 'session.json')
  }

  private async checkDirectory(): Promise<void> {
    const info = await inspect(dirname(this.teamPath))
    if (info && !info.isDirectory()) {
      throw new Error('.orca must be a directory inside this workspace, not a symbolic link.')
    }
  }

  defaults(): TeamSettings {
    return { team: initialTeam(this.chinese), saved: false, revision: '', launches: [] }
  }

  async load(): Promise<TeamSettings> {
    await this.checkDirectory()
    const [source, local] = await Promise.all([read(this.teamPath), read(this.launchesPath)])
    const team = source === null ? initialTeam(this.chinese) : teamSchema.parse(JSON.parse(source))
    const launches = local === null ? [] : launchesSchema.parse(JSON.parse(local))
    return {
      team,
      launches: launches.filter((launch) =>
        team.slots.some((slot) => slot.id === launch.slotId && slot.harness === launch.harness)
      ),
      saved: source !== null,
      revision: digest(JSON.stringify([source, local]))
    }
  }

  async save(revision: string, team: Team, launches: SlotLaunch[]): Promise<TeamSettings> {
    const parsed = teamSchema.parse(team)
    const local = launchesSchema.parse(launches)
    const used = new Set<string>()
    for (const entry of local) {
      if (
        used.has(entry.slotId) ||
        !parsed.slots.some((s) => s.id === entry.slotId && s.harness === entry.harness)
      ) {
        throw new Error('Launch settings must match a unique slot and harness.')
      }
      if (entry.executable && !isAbsolute(entry.executable)) {
        throw new Error('Use an absolute executable path or leave it empty for PATH lookup.')
      }
      used.add(entry.slotId)
    }
    const plan = serialize(parsed)
    const commands = serialize(local)
    const current = await this.load()
    assertRevision(revision, current)
    await mkdir(dirname(this.teamPath), { recursive: true })
    await this.checkDirectory()
    if (JSON.stringify(current.launches) !== JSON.stringify(local)) {
      await mkdir(dirname(this.launchesPath), { recursive: true })
      await replaceFile(this.launchesPath, commands)
    }
    if (!current.saved || JSON.stringify(parsed) !== JSON.stringify(current.team)) {
      await replaceFile(this.teamPath, plan)
    }
    return this.load()
  }

  async restore(): Promise<Session> {
    const source = await read(this.sessionPath, 64 * 1024 * 1024)
    return source === null ? { version: 1, events: [] } : sessionSchema.parse(JSON.parse(source))
  }

  async checkpoint(text: string): Promise<void> {
    await mkdir(dirname(this.sessionPath), { recursive: true })
    await replaceFile(this.sessionPath, text)
  }
}
