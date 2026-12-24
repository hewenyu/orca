import { fileIdentity, fileRevision } from './desktop-file-revision'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { lstat, mkdir, unlink, writeFile } from 'node:fs/promises'
import type { z } from 'zod'
import type { LocalFileOperation } from '../../shared/rpc-contract/client-ui/local-host-params'
import { renameLocalPathSerializedByDestination } from './destination-serialized-local-rename'

type Entry = { path: string; file: string; info?: string; identity: string; revision: string }
const entries = new Map<string, Entry>()

function destinations(id: string) {
  const basename = `sunshine-${id}`
  if (process.platform === 'darwin') {
    return { file: join(homedir(), '.Trash', basename) }
  }
  if (process.platform !== 'linux') {
    throw new Error('The system trash is unavailable on this platform.')
  }
  const data = process.env.XDG_DATA_HOME
  const trash = join(data && isAbsolute(data) ? data : join(homedir(), '.local/share'), 'Trash')
  return {
    file: join(trash, 'files', basename),
    info: join(trash, 'info', `${basename}.trashinfo`)
  }
}

async function prepare(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 })
  const stats = await lstat(path)
  if (
    !stats.isDirectory() ||
    (process.getuid && stats.uid !== process.getuid()) ||
    stats.mode & 0o022
  ) {
    throw new Error('The trash directory is not private.')
  }
}

function trashInfo(path: string) {
  const date = new Date()
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `[Trash Info]\nPath=${encoded}\nDeletionDate=${local.toISOString().slice(0, 19)}\n`
}

async function restore(path: string, id: string) {
  const entry = entries.get(id)
  if (!entry || entry.path !== path) {
    throw new Error('This entry cannot be restored here.')
  }
  await renameLocalPathSerializedByDestination(entry.file, path, async () => {
    if ((await fileIdentity(entry.file)) !== entry.identity) {
      throw new Error('The trash entry has changed.')
    }
  })
  entries.delete(id)
  if (entry.info) {
    await unlink(entry.info).catch(() => {})
  }
  return { ok: true, revision: entry.revision }
}

export async function desktopFileOperation(
  path: string,
  action: z.infer<typeof LocalFileOperation>['action'],
  destination?: string
) {
  if (action.kind === 'inspect') {
    return { ok: true, revision: await fileRevision(path) }
  }
  if (action.kind === 'rename') {
    if (!destination) {
      throw new Error('Missing rename target.')
    }
    let identity = ''
    await renameLocalPathSerializedByDestination(path, destination, async () => {
      identity = await fileIdentity(path)
      if (action.expected && identity !== action.expected) {
        throw new Error('The original item has been replaced. The new item has been kept.')
      }
    })
    return { ok: true, identity }
  }
  if (action.kind === 'restore') {
    return restore(path, action.id)
  }
  const stats = await lstat(path)
  const identity = await fileIdentity(path)
  const id = randomUUID()
  const { file, info } = destinations(id)
  if (info) {
    await prepare(dirname(dirname(file)))
    await prepare(dirname(info))
  }
  await prepare(dirname(file))
  if (stats.dev !== (await lstat(dirname(file))).dev) {
    throw new Error('Cannot move an item on another volume to the home trash.')
  }
  if (info) {
    await writeFile(info, trashInfo(path), { flag: 'wx', mode: 0o600 })
  }
  let revision = ''
  try {
    await renameLocalPathSerializedByDestination(path, file, async () => {
      revision = await fileRevision(path)
      if (
        identity !== (await fileIdentity(path)) ||
        (action.expected && action.expected !== revision)
      ) {
        throw new Error('The item changed after this action. Your changes have been kept.')
      }
    })
  } catch (error) {
    if (info) {
      await unlink(info).catch(() => {})
    }
    throw error
  }
  entries.set(id, { path, file, info, identity, revision })
  if (entries.size > 2048) {
    const oldest = entries.keys().next().value
    if (oldest) {
      entries.delete(oldest)
    }
  }
  return { ok: true, id }
}
