// The same entry point runs locally and on Kiln. Never publish or use signing credentials here.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { artifact } from './artifact.mjs'
import { stagePhone } from './stage-phone.mjs'

const root = join(import.meta.dirname, '../..')
const output = join(root, 'out/nsh-dist')
const desktop = { linux: 'linux', win32: 'windows', darwin: 'macos' }[process.platform]
const arch = { x64: 'x86_64', arm64: 'arm64' }[process.arch]
const checksums = {
  'linux-x86_64': '9a7ac692f1c229df476be8ff83a3c5912d271453b644e313f02cb19d18696070',
  'linux-arm64': 'd7d54b8a62aa8bd4a9fb73fcc0abce8cc565185926f226aa90f48622f3e410a3',
  'macos-arm64': 'ee1aed2a4d111fe90e6cceca4b9d5f834c9e11cfda525f8be984261a329c06de',
  'macos-x86_64': '23ccbfa71f50eb312e57862b7b843a15b23c1b9a9464cfc30735b1c07a18e324',
  'windows-x86_64': '7952c84b165e13515bd2ad2787ef22622e49ce88cb8d877825e40b40f3aff4be',
  'windows-arm64': '28e4001f1cbcf8ad704d0c6c9cd317859996764713109ec0f9f4dc54215650ea'
}
const platform = `${desktop}-${arch}`
assert.ok(Object.hasOwn(checksums, platform), 'Unsupported NSH runner')
const target = process.argv[2] ?? desktop
assert.ok(
  target === desktop || target === 'android' || (desktop === 'macos' && target === 'ios'),
  'Run this job on its native host'
)
const extension = desktop === 'windows' ? 'zip' : 'tar.gz'
const archive = await artifact(
  `https://github.com/longbridge/nsh/releases/download/v0.6.1/nsh-${platform}.${extension}`,
  checksums[platform]
)
await mkdir(output, { recursive: true })
const temp = await mkdtemp(join(root, 'out/.nsh-ci-'))
try {
  execFileSync('tar', ['-xf', archive, '-C', temp], { stdio: 'inherit' })
  const nsh = join(temp, 'nsh', 'bin', desktop === 'windows' ? 'nsh.exe' : 'nsh')
  const env = {
    ...process.env,
    ORCA_BACKGROUND_LAUNCH: '1',
    SUNSHINE_OUTPUT_DIR: output,
    NSH_RUNTIME: join(temp, 'nsh/runtime'),
    PATH: join(temp, 'nsh/bin') + delimiter + process.env.PATH
  }
  const tsc = join(root, 'node_modules/.bin/tsc')
  if (desktop === 'linux' && !env.NSH_TSC && existsSync(tsc)) {
    env.NSH_TSC = tsc
  }
  for (const name of Object.keys(env)) {
    if (/^SUNSHINE_(UPDATE|ANDROID|IOS)_/.test(name)) {
      delete env[name]
    }
  }
  function run(file, ...args) {
    execFileSync(
      process.execPath,
      ['--import', 'tsx', join(import.meta.dirname, `${file}.mjs`), ...args],
      { cwd: root, env, stdio: 'inherit' }
    )
  }
  await stagePhone()
  for (const app of ['desktop', 'mobile', 'tests']) {
    execFileSync(nsh, ['check', `v2/${app}`], { cwd: root, env, stdio: 'inherit' })
  }
  if (target === 'ios') {
    run('package', 'ios-simulator')
  }
  run('package', target)
  if (target === desktop) {
    const { name, version } = JSON.parse(await readFile(join(root, 'v2/desktop/nsh.json'), 'utf8'))
    const file = join(
      output,
      `${name}-${version}-${target}-${arch === 'arm64' ? 'aarch64' : arch}.${extension}`
    )
    assert.ok((await stat(file)).size > 0)
    if (desktop === 'linux') {
      run('verify-local')
      run('verify-package', file)
    }
    // Use a throwaway key to exercise manifest creation without enabling updates
    // in the CI artifact or uploading a test signature.
    const key = join(temp, 'test')
    execFileSync(nsh, ['keygen', key], { env, stdio: 'ignore' })
    env.SUNSHINE_UPDATE_SECRET_FILE = `${key}.secret`
    env.SUNSHINE_UPDATE_PUBLIC_KEY = (await readFile(`${key}.pub`, 'utf8')).trim()
    env.SUNSHINE_OUTPUT_DIR = temp
    run('update-manifest', file)
    assert.ok((await stat(join(temp, 'latest.json.sig'))).size > 0)
    console.log('PASS signed the complete desktop archive with a temporary test key')
  }
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 })
}
