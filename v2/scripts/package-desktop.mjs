import { execFileSync } from 'node:child_process'
import { digest } from './artifact.mjs'
import { chmod, copyFile, cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import { currentTarget } from '../../config/scripts/orcad-distribution/prebuilds/server-build-target.mjs'
import { computeOrcadFullVersion } from '../../config/scripts/orcad-distribution/server-bundle/orcad-artifact-version.mjs'
import { NODE_RUNTIME_ASSETS } from '../../src/shared/node-runtime/node-runtime-pin.ts'
import { orcadAgentBrowserNativeName } from '../../src/shared/remote-runtime/orcad-distribution/orcad-agent-browser-name.ts'
import { ORCAD_VERSION_FILENAME } from '../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'

const root = join(import.meta.dirname, '../..')
const windows = process.platform === 'win32'
const suffix = windows ? '.exe' : ''

async function copy(source, destination) {
  await mkdir(dirname(destination), { recursive: true })
  await copyFile(source, destination)
}

async function copyRuntime(dir) {
  const host = join(root, 'out/orcad')
  const marker = (await readFile(join(host, '.runtime-node'), 'utf8')).trim()
  const target = currentTarget()
  if (NODE_RUNTIME_ASSETS[target]?.executableSha256 !== marker) {
    throw new Error(`Rebuild orcad on ${target} before packaging.`)
  }
  const relative = join('out/runtimes', `node-${marker}`, windows ? 'node.exe' : 'bin/node')
  const installed = join(dir, relative)
  await copy(join(root, relative), installed)
  if ((await digest(installed)) !== marker) {
    throw new Error('Packaged Node failed integrity verification')
  }
  const orcadDir = join(dir, 'out/orcad')
  await cp(host, orcadDir, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => !basename(source).startsWith('agent-browser-')
  })
  const [platform, arch] = target.split('-')
  const agentBrowserFilename = orcadAgentBrowserNativeName(
    platform,
    arch,
    target.endsWith('-musl') ? 'musl' : 'glibc'
  )
  await writeFile(
    join(orcadDir, ORCAD_VERSION_FILENAME),
    computeOrcadFullVersion(orcadDir, { target, agentBrowserFilename })
  )
  for (const path of [
    'v2/scripts/sunshine-headless-daemon.mjs',
    'v2/desktop/nsh.json',
    'LICENSE',
    'v2/desktop/ui/Geist-OFL.txt',
    'v2/desktop/ui/Lucide-LICENSE.txt'
  ]) {
    await copy(join(root, path), join(dir, path))
  }
}

function launcher(work, brand) {
  const args = ['rustc', '--release', '--locked']
  if (windows) {
    const resource = join(work, 'icon.res')
    execFileSync('rc.exe', ['/nologo', `/fo${resource}`, 'icon.rc'], {
      cwd: brand,
      stdio: 'inherit'
    })
    args.push('--', '-C', `link-arg=${resource}`)
  }
  execFileSync('cargo', args, {
    cwd: join(root, 'v2/launcher'),
    stdio: 'inherit',
    env: { ...process.env, CARGO_TARGET_DIR: join(work, 'launcher') }
  })
  return join(work, 'launcher/release', `sunshine-launcher${suffix}`)
}

async function linuxEntry(dir, app, brand) {
  const icon = `${app.id}.png`
  await copy(join(brand, 'linux/512.png'), join(dir, icon))
  await copy(join(root, 'v2/bin/register-linux'), join(dir, 'register-linux'))
  await chmod(join(dir, 'register-linux'), 0o755)
  const entry = join(dir, `${app.id}.desktop`)
  const content = (await readFile(entry, 'utf8')).replace(
    'Categories=Utility;',
    'Categories=Development;IDE;'
  )
  await writeFile(entry, content)
}

export async function packageDesktop({ work, output, app, brand, target, nsh }) {
  const bundle = target === 'macos' ? `${app.name}.app` : app.name
  const dir = join(output, bundle)
  const runner = target === 'macos' ? join(dir, 'Contents/MacOS') : dir
  const assets = target === 'macos' ? join(dir, 'Contents/Resources') : runner
  const executable = join(runner, `${app.name}${suffix}`)
  const native = launcher(work, brand)
  await rename(executable, join(runner, `sunshine-ui${suffix}`))
  await copy(native, executable)
  const daemonBin = join(assets, `v2/bin/sunshine-headless-daemon${suffix}`)
  const keepAwakeBin = join(assets, `v2/bin/sunshine-keep-awake${suffix}`)
  await copy(native, daemonBin)
  await copy(windows ? native : join(root, 'v2/bin/sunshine-keep-awake'), keepAwakeBin)
  if (!windows) {
    await chmod(executable, 0o755)
    await chmod(daemonBin, 0o755)
    await chmod(keepAwakeBin, 0o755)
  }
  await copyRuntime(assets)
  await copy(join(nsh, 'LICENSE-APACHE'), join(assets, 'LICENSE-NSH'))
  if (target === 'linux') {
    await linuxEntry(dir, app, brand)
  }
  if (target === 'macos') {
    await copy(join(brand, 'macos/Sunshine.icns'), join(dir, 'Contents/Resources/AppIcon.icns'))
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', dir], { stdio: 'inherit' })
    execFileSync('codesign', ['--verify', '--deep', '--strict', dir], { stdio: 'inherit' })
  }
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch]
  if (!arch) {
    throw new Error('Unsupported archive architecture')
  }
  const archive = `${app.name}-${app.version}-${target}-${arch}.${windows ? 'zip' : 'tar.gz'}`
  const args = windows ? ['-a', '-cf', archive] : ['-czf', archive]
  execFileSync('tar', [...args, bundle], {
    cwd: output,
    stdio: 'inherit',
    env: { ...process.env, COPYFILE_DISABLE: '1' }
  })
  return archive
}
