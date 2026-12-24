import { createHash } from 'node:crypto'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'

async function details(path: string) {
  const stats = await lstat(path, { bigint: true })
  const identity = `${stats.dev}:${stats.ino}:${stats.birthtimeNs}`
  const stamp = stats.isDirectory()
    ? `${identity}:${stats.mode}`
    : `${identity}:${stats.mode}:${stats.mtimeNs}:${stats.size}`
  return { identity, stamp, directory: stats.isDirectory() }
}

export async function fileIdentity(path: string) {
  return (await details(path)).identity
}

export async function fileRevision(path: string) {
  const hash = createHash('sha256')
  async function update(file: string, name: string) {
    const info = await details(file)
    hash.update(JSON.stringify([name, info.stamp]))
    if (info.directory) {
      const children = await readdir(file)
      for (const child of children.sort()) {
        await update(join(file, child), child)
      }
      hash.update(']')
      if (info.identity !== (await fileIdentity(file))) {
        throw new Error('The directory changed during this operation.')
      }
    }
  }
  await update(path, '')
  return hash.digest('hex')
}
