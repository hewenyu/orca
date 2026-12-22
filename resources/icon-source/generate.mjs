// Render this edition's vector master with Inkscape. No platform SDK is needed.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
for (const dir of ['build', 'tray', 'app-icons']) {
  mkdirSync(dir, { recursive: true })
}
const logo = readFileSync('logo.svg', 'utf8')
const dawn = logo
  .replace('#34477d', '#9f557a')
  .replace('#17264e', '#603458')
  .replace('#0d1732', '#352140')
  .replace('#dcf2ff', '#ffe9ce')
  .replace('#91c9ff', '#ffb589')
const ocean = logo
  .replace('#34477d', '#177eb5')
  .replace('#17264e', '#075d9c')
  .replace('#0d1732', '#073461')
  .replace('#ffc35d', '#62efd7')
  .replace('#fff4bf', '#ddfff7')
const tray = logo
  .replace(/<rect[^>]*\/>/, '')
  .replaceAll(/fill="url\(#[^)]+\)"/g, 'fill="black"')
  .replace('0 0 1024 1024', '118 112 790 790')
const dock = (svg) => svg.replace('0 0 1024 1024', '-122 -122 1268 1268')
const png = (svg, size) =>
  execFileSync(
    'inkscape',
    ['--pipe', '--export-type=png', '--export-filename=-', `--export-width=${size}`],
    { input: svg, maxBuffer: 8 * 1024 * 1024 }
  )
const save = (path, svg, size) => writeFileSync(`${path}.png`, png(svg, size))

save('icon', logo, 256)
save('icon-dev', logo, 256)
save('icon-dev-mac', dock(logo), 512)
save('build/icon', logo, 1024)
save('app-icons/yueban-dawn', dawn, 512)
save('app-icons/yueban-dawn-mac', dock(dawn), 512)
save('app-icons/yueban-ocean', ocean, 512)
save('tray/yueban-menu-barTemplate', tray, 18)
save('tray/yueban-menu-barTemplate@2x', tray, 36)

// ICO stores a directory of 16-byte entries followed by their PNG representations.
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const directory = Buffer.alloc(6 + sizes.length * 16)
directory.writeUInt16LE(1, 2)
directory.writeUInt16LE(sizes.length, 4)
let offset = directory.length
const images = sizes.map((size, index) => {
  const data = png(logo, size)
  const at = 6 + index * 16
  directory[at] = directory[at + 1] = size % 256
  directory.writeUInt16LE(1, at + 4)
  directory.writeUInt16LE(32, at + 6)
  directory.writeUInt32LE(data.length, at + 8)
  directory.writeUInt32LE(offset, at + 12)
  offset += data.length
  return data
})
writeFileSync('build/icon.ico', Buffer.concat([directory, ...images]))

function chunk(type, data) {
  const header = Buffer.alloc(8)
  header.write(type, 0, 'ascii')
  header.writeUInt32BE(8 + data.length, 4)
  return Buffer.concat([header, data])
}
const slots = {
  icp4: 16,
  icp5: 32,
  icp6: 64,
  ic07: 128,
  ic08: 256,
  ic09: 512,
  ic10: 1024,
  ic11: 32,
  ic12: 64,
  ic13: 256,
  ic14: 512
}
const items = Object.entries(slots).map(([type, size]) =>
  chunk(type, png(size <= 64 ? logo : dock(logo), size))
)
writeFileSync('build/icon.icns', chunk('icns', Buffer.concat(items)))
