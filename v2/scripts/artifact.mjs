import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

const cache = resolve(
  process.env.SUNSHINE_NSH_CACHE || join(homedir(), '.cache', 'sunshine', 'nsh-0.6.1')
)

export async function digest(path) {
  const hash = createHash('sha256')
  try {
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk)
    }
    return hash.digest('hex')
  } catch (error) {
    if (error.code === 'ENOENT') {
      return
    }
    throw error
  }
}

export async function artifact(url, hash) {
  await mkdir(cache, { recursive: true })
  const file = join(cache, basename(url))
  const found = await digest(file)
  if (found === hash) {
    return file
  }
  if (found) {
    throw new Error(`Unexpected SHA-256 for ${file}. Remove the corrupt download.`)
  }
  const temp = await mkdtemp(join(cache, 'download-'))
  try {
    const path = join(temp, 'asset')
    execFileSync('curl', ['--proto', '=https', '-fsSL', '--retry', '3', '-o', path, url], {
      stdio: 'inherit'
    })
    if ((await digest(path)) !== hash) {
      throw new Error(`Unexpected SHA-256 for ${url}`)
    }
    await rename(path, file)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  return file
}
