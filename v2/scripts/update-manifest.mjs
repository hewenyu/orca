import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, readFile, realpath, rename, rm, mkdir, stat } from 'node:fs/promises'
import { join, resolve, basename, extname } from 'node:path'
import { digest } from './artifact.mjs'
import { releaseInfo, dist as dir } from './release-info.mjs'

const app = await releaseInfo()
if (!app.updater?.publicKey || !process.env.SUNSHINE_UPDATE_SECRET_FILE) {
  throw new Error('Pass SUNSHINE_UPDATE_PUBLIC_KEY and SUNSHINE_UPDATE_SECRET_FILE to the signer')
}
const key = await realpath(process.env.SUNSHINE_UPDATE_SECRET_FILE)
const archives = process.argv.slice(2).map((path) => resolve(path))
const platforms = new Map()
for (const archive of archives) {
  const file = basename(archive)
  const prefix = `${app.name}-${app.version}-`
  const match = file
    .slice(prefix.length)
    .match(/^(linux|macos|windows)-(aarch64|x86_64)\.(zip|tar\.gz)$/)
  if (
    !file.startsWith(prefix) ||
    !match ||
    (match[1] === 'windows') !== (extname(file) === '.zip')
  ) {
    throw new Error(`Unexpected archive ${file}`)
  }
  const platform = `${match[1]}-${match[2]}`
  if (platforms.has(platform)) {
    throw new Error(`Duplicate archive for ${platform}`)
  }
  platforms.set(platform, archive)
}

await mkdir(dir, { recursive: true })
const work = await mkdtemp(join(dir, '.manifest-'))
try {
  await writeFile(join(work, 'nsh.json'), JSON.stringify(app))
  const args = ['update-manifest', '--entry', work, '--key', key, '--out', work]
  const links = new Map()
  for (const platform of ['ios', 'android']) {
    const url = process.env[`SUNSHINE_${platform.toUpperCase()}_URL`]
    if (url) {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        throw new Error('Mobile release links must use HTTPS without credentials')
      }
      links.set(platform, url)
      args.push('--link', `${platform}=${url}`)
    }
  }
  if (!platforms.size && !links.size) {
    throw new Error('Provide desktop archives or mobile release links')
  }
  if (process.env.SUNSHINE_UPDATE_NOTES) {
    const notes = join(work, 'notes.md')
    await writeFile(notes, await readFile(process.env.SUNSHINE_UPDATE_NOTES))
    args.push('--notes', notes)
  }
  execFileSync('nsh', [...args, ...archives], { stdio: 'inherit' })
  const manifest = JSON.parse(await readFile(join(work, 'latest.json'), 'utf8'))
  if (manifest.id !== app.id || manifest.version !== app.version) {
    throw new Error('Release identity mismatch')
  }
  if (Object.keys(manifest.platforms).length !== platforms.size + links.size) {
    throw new Error('Unexpected release platforms')
  }
  for (const [platform, url] of links) {
    if (manifest.platforms[platform]?.url !== url) {
      throw new Error(`Release link mismatch for ${platform}`)
    }
  }
  for (const [platform, path] of platforms) {
    const asset = manifest.platforms[platform]
    if (
      asset?.url !== basename(path) ||
      !asset.size ||
      asset.size !== (await stat(path)).size ||
      !asset.sha256 ||
      asset.sha256 !== (await digest(path))
    ) {
      throw new Error(`Archive integrity mismatch for ${platform}`)
    }
  }
  for (const file of ['latest.json.sig', 'latest.json']) {
    await rename(join(work, file), join(dir, file))
  }
} finally {
  await rm(work, { force: true, recursive: true })
}
