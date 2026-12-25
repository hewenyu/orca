import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function notices(assets, nsh, target) {
  const root = join(import.meta.dirname, '../..')
  const intl = await realpath(join(root, 'mobile/node_modules/@formatjs/intl-pluralrules'))
  const paths = {
    Sunshine: join(root, 'LICENSE'),
    NSH: join(nsh, 'LICENSE-APACHE'),
    Lucide: join(root, 'v2/desktop/ui/Lucide-LICENSE.txt'),
    TweetNaCl: join(root, 'node_modules/tweetnacl/LICENSE'),
    noble: join(root, 'node_modules/@noble/hashes/LICENSE'),
    Zod: join(root, 'node_modules/zod/LICENSE'),
    FormatJS: join(intl, 'LICENSE.md'),
    BigDecimal: join(intl, '../bigdecimal/LICENSE.md')
  }
  const licenses = join(assets, 'licenses')
  await mkdir(licenses)
  for (const [name, path] of Object.entries(paths)) {
    await copyFile(path, join(licenses, `${name}.txt`))
  }
  if (target === 'android') {
    await writeFile(
      join(licenses, 'ZXing.txt'),
      'ZXing Core 3.5.3, Copyright ZXing authors. Apache License 2.0 (see NSH.txt). https://github.com/zxing/zxing\n'
    )
  }
}
export async function mobileBundle({ cli, work, output, nsh, target }) {
  const assets = join(output, 'assets')
  const dir = join(assets, 'nsh')
  execFileSync(cli, ['build', work, '--release', '--out', dir], { stdio: 'inherit' })
  // Embedded NSH 0.6.1 loads bytecode from the signed application bundle.
  for (const file of ['bundle.js', 'bundle.js.map']) {
    await rm(join(dir, file), { force: true })
  }
  await notices(assets, nsh, target)
  return assets
}
