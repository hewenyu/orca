import { execFileSync } from 'node:child_process'
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rename,
  symlink,
  unlink,
  writeFile
} from 'node:fs/promises'
import { join, dirname } from 'node:path'

const root = join(import.meta.dirname, '../..')

async function copyExec(source, destination) {
  await mkdir(dirname(destination), { recursive: true })
  await copyFile(source, destination)
  await chmod(destination, 0o755)
}

function buildCppBinaries(work, target) {
  const buildDir = join(root, 'cpp/build')
  const args = [
    '-B',
    buildDir,
    '-S',
    join(root, 'cpp'),
    '-G',
    'Ninja',
    '-DCMAKE_BUILD_TYPE=Release'
  ]
  if (target === 'macos') {
    args.push('-DCMAKE_OSX_ARCHITECTURES=arm64')
  }
  execFileSync('cmake', args, { stdio: 'inherit' })
  execFileSync('cmake', ['--build', buildDir], { stdio: 'inherit' })
  return buildDir
}

async function copyAssets(dir) {
  for (const path of [
    'v2/desktop/nsh.json',
    'LICENSE',
    'v2/desktop/ui/Geist-OFL.txt',
    'v2/desktop/ui/Lucide-LICENSE.txt'
  ]) {
    const dst = join(dir, path)
    await mkdir(dirname(dst), { recursive: true })
    await copyFile(join(root, path), dst)
  }
}

async function linuxEntry(dir, app, brand) {
  const icon = `${app.id}.png`
  await copyFile(join(brand, 'linux/512.png'), join(dir, icon))
  await copyExec(join(root, 'v2/bin/register-linux'), join(dir, 'register-linux'))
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
  const executable = join(runner, app.name)
  const cppDir = buildCppBinaries(work, target)

  await rename(executable, join(runner, 'sunshine-ui'))
  await copyExec(join(cppDir, 'Sunshine'), executable)

  const binDir = join(assets, 'v2/bin')
  await mkdir(binDir, { recursive: true })
  await copyExec(join(cppDir, 'sunshined'), join(binDir, 'sunshined'))
  await copyExec(join(cppDir, 'sunshine'), join(binDir, 'sunshine'))
  await copyExec(join(cppDir, 'sunshine-keep-awake'), join(binDir, 'sunshine-keep-awake'))
  const headlessAlias = join(binDir, 'sunshine-headless-daemon')
  await unlink(headlessAlias).catch(() => {})
  await symlink('sunshined', headlessAlias)

  await copyAssets(assets)
  await copyFile(join(nsh, 'LICENSE-APACHE'), join(assets, 'LICENSE-NSH'))
  if (target === 'linux') {
    await linuxEntry(dir, app, brand)
  }
  if (target === 'macos') {
    await copyFile(join(brand, 'macos/Sunshine.icns'), join(dir, 'Contents/Resources/AppIcon.icns'))
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', dir], { stdio: 'inherit' })
    execFileSync('codesign', ['--verify', '--deep', '--strict', dir], { stdio: 'inherit' })
  }
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch]
  if (!arch) {
    throw new Error('Unsupported archive architecture')
  }
  const archive = `${app.name}-${app.version}-${target}-${arch}.tar.gz`
  execFileSync('tar', ['-czf', archive, bundle], {
    cwd: output,
    stdio: 'inherit',
    env: { ...process.env, COPYFILE_DISABLE: '1' }
  })
  return archive
}
