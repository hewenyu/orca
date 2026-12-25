import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const v2 = join(import.meta.dirname, '..')
export const dist = resolve(process.env.SUNSHINE_OUTPUT_DIR || join(v2, '../out/nsh-dist'))
const read = async (path) => JSON.parse(await readFile(path, 'utf8'))
const identity = await read(join(v2, '../src/shared/app-lifecycle/identity/personal-brand.json'))

export async function releaseInfo(source = join(v2, 'desktop'), mobile = false) {
  const app = await read(join(source, 'nsh.json'))
  if (app.id !== identity.appId || app.name !== identity.productName) {
    throw new Error('Unexpected app identity')
  }
  if (!/^\d+\.\d+\.\d+$/.test(app.version) || !Number.isSafeInteger(app.build) || app.build < 1) {
    throw new Error('Invalid release version')
  }
  if (mobile) {
    const desktop = await read(join(v2, 'desktop/nsh.json'))
    if (app.version !== desktop.version || app.build !== desktop.build) {
      throw new Error('Inconsistent mobile version or build')
    }
    return app
  }
  const trust = process.env.SUNSHINE_UPDATE_PUBLIC_KEY?.trim()
  const url = process.env.SUNSHINE_UPDATE_URL?.trim()
  if (url && !trust) {
    throw new Error('An update URL requires a trusted public key')
  }
  if (trust) {
    app.updater = url
      ? { url, publicKey: trust }
      : { github: identity.releaseRepo, publicKey: trust }
  }
  return app
}
