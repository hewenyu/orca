import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { packageIos } from './package-ios.mjs'
import { packageAndroid } from './package-android.mjs'
import { stagePhone } from './stage-phone.mjs'
import { stageLocales } from './stage-locales.mjs'
import { releaseInfo, dist } from './release-info.mjs'
import { packageDesktop } from './package-desktop.mjs'

const v2 = join(import.meta.dirname, '..')
const brand = join(v2, 'brand')
const target = process.argv[2]
const desktop = { linux: 'linux', win32: 'windows', darwin: 'macos' }[process.platform]
const mobile = ['android', 'ios', 'ios-simulator'].includes(target)
async function nshtools() {
  const binary = process.platform === 'win32' ? 'nsh.exe' : 'nsh'
  const executable = process.env.PATH.split(delimiter)
    .map((dir) => join(dir, binary))
    .find((dir) => existsSync(dir))
  if (!executable) {
    throw new Error('Install NSH 0.6.1 first')
  }
  const cli = await realpath(executable)
  const nsh = dirname(dirname(cli))
  const runtime = process.env.NSH_RUNTIME || join(nsh, 'runtime')
  if (!execFileSync(cli, ['--version'], { encoding: 'utf8' }).startsWith('nsh 0.6.1 ')) {
    throw new Error('Expected NSH 0.6.1')
  }
  return { cli, nsh, runtime }
}

async function stage(work) {
  const source = join(v2, mobile ? 'mobile' : 'desktop')
  const app = await releaseInfo(source, mobile)
  await (mobile ? stagePhone() : stageLocales())
  await cp(source, work, {
    recursive: true,
    filter: (path) => !['target', 'validation', '.nsh'].some((dir) => path === join(source, dir))
  })
  await cp(join(source, '.nsh/languages'), join(work, '.nsh/languages'), { recursive: true })
  if (!mobile) {
    const build = { name: app.name, version: app.version, updater: Boolean(app.updater) }
    await writeFile(
      join(work, 'ui/build.generated.ts'),
      `export const appBuild = ${JSON.stringify(build)}\n`
    )
  }
  await writeFile(join(work, 'nsh.json'), JSON.stringify(app))
  return app
}

async function pack() {
  if (
    !target ||
    !(mobile || target === desktop) ||
    (target.startsWith('ios') && desktop !== 'macos')
  ) {
    throw new Error(`Use node v2/scripts/package.mjs ${desktop} or android. iOS needs macOS.`)
  }
  const { cli, nsh, runtime } = await nshtools()
  const work = await mkdtemp(join(v2, '.package-'))
  let output
  try {
    await mkdir(dist, { recursive: true })
    output = await mkdtemp(join(dist, '.artifacts-'))
    const app = await stage(work)
    const args = ['package', work, '--target', target, '--out', output]
    const options = { cli, work, output, app, brand, target, nsh }
    let file
    if (target === 'android') {
      file = await packageAndroid(options)
    } else if (mobile) {
      file = await packageIos(options)
    } else {
      execFileSync(cli, args, { stdio: 'inherit', env: { ...process.env, NSH_RUNTIME: runtime } })
      file = await packageDesktop(options)
    }
    await rename(join(output, file), join(dist, file))
    console.log(`Packaged ${join(dist, file)}`)
  } finally {
    for (const path of [work, output]) {
      if (path) {
        await rm(path, { recursive: true, force: true, maxRetries: 3 })
      }
    }
  }
}
await pack()
