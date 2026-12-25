import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { glyphs } from '../desktop/ui/glyphs.generated.ts'

const root = fileURLToPath(new URL('../brand/', import.meta.url))
const mark = await readFile(join(root, 'solar-aperture.svg'), 'utf8')
const blades = mark
  .slice(mark.indexOf('>') + 1, mark.indexOf('</svg>'))
  .replaceAll(' href=', ' xlink:href=')
const ink = '#191918'
const profile = await mkdtemp(join(tmpdir(), 'sunshine-icons-'))
const updates = process.argv.includes('--check') ? [] : undefined

async function save(path, data) {
  const file = join(root, path)
  if (updates) {
    if (!(await readFile(file)).equals(Buffer.from(data))) {
      updates.push(path)
    }
    return
  }
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, data)
}

function tile({ inset = 7, radius = 14, tray = false, foreground = false } = {}) {
  const size = (64 - inset * 2) / 64
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">
<defs><linearGradient id="sun" gradientUnits="userSpaceOnUse" x1="20" y1="6" x2="47" y2="58">
  <stop stop-color="#ffe597"/><stop offset=".48" stop-color="#ffc453"/><stop offset="1" stop-color="#ff8733"/>
</linearGradient></defs>
${tray || foreground ? '' : `<rect fill="${ink}" width="64" height="64" rx="${radius}"/>`}
<g transform="translate(${inset} ${inset}) scale(${size})" fill="${tray ? 'black' : 'url(#sun)'}">${blades}</g>
</svg>`
}

function png(source, size, opaque = false) {
  const result = execFileSync(
    'inkscape',
    [
      '--pipe',
      '--export-type=png',
      '--export-filename=-',
      `--export-width=${size}`,
      `--export-height=${size}`
    ],
    {
      input: source,
      env: { ...process.env, INKSCAPE_PROFILE_DIR: profile },
      maxBuffer: 8 * 1024 * 1024
    }
  )
  const rendered = PNG.sync.read(result)
  if (rendered.width !== size || rendered.height !== size) {
    throw new Error('Invalid icon dimensions')
  }
  return PNG.sync.write(rendered, { colorType: opaque ? 2 : 6 })
}

function icnsChunk(type, data) {
  const header = Buffer.alloc(8)
  header.write(type)
  header.writeUInt32BE(data.length + header.length, 4)
  return Buffer.concat([header, data])
}

function macIcon(images) {
  const types = {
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
  return icnsChunk(
    'icns',
    Buffer.concat(Object.entries(types).map(([type, size]) => icnsChunk(type, images.get(size))))
  )
}

function windowsIcon(images) {
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  const parts = sizes.map((size, index) => {
    const image = images.get(size)
    const position = 6 + index * 16
    header[position] = header[position + 1] = size % 256
    header.writeUInt16LE(1, position + 4)
    header.writeUInt16LE(32, position + 6)
    header.writeUInt32LE(image.length, position + 8)
    header.writeUInt32LE(offset, position + 12)
    offset += image.length
    return image
  })
  return Buffer.concat([header, ...parts])
}

async function android() {
  for (const name of ['House', 'Layers', 'Settings']) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="black" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg>`
    await save(`android/res/drawable-xxxhdpi/ic_tab_${name.toLowerCase()}.png`, png(svg, 96))
  }
  await save(
    'android/res/drawable-xxxhdpi/ic_foreground.png',
    png(tile({ foreground: true, inset: 12 }), 432)
  )
  await save(
    'android/res/drawable-xxxhdpi/ic_monochrome.png',
    png(tile({ tray: true, inset: 12 }), 432)
  )
  await save(
    'android/res/values/colors.xml',
    `<resources><color name="sunshine_ink">${ink}</color></resources>\n`
  )
  for (const api of [26, 33]) {
    await save(
      `android/res/mipmap-anydpi-v${api}/ic_launcher.xml`,
      `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/sunshine_ink"/>
  <foreground android:drawable="@drawable/ic_foreground"/>
${api >= 33 ? '  <monochrome android:drawable="@drawable/ic_monochrome"/>\n' : ''}</adaptive-icon>
`
    )
  }
}

try {
  const images = new Map(
    [16, 24, 32, 48, 64, 128, 256, 512, 1024].map((size) => [size, png(tile(), size)])
  )
  await save('../desktop/ui/solar-aperture.svg', mark)
  for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) {
    await save(`linux/${size}.png`, images.get(size))
  }
  await save('macos/Sunshine.icns', macIcon(images))
  await save('windows/Sunshine.ico', windowsIcon(images))
  await save('tray/Template.png', png(tile({ tray: true, inset: 0 }), 18))
  await save('tray/Template@2x.png', png(tile({ tray: true, inset: 0 }), 36))
  await save('ios/AppIcon.appiconset/AppIcon.png', png(tile({ radius: 0 }), 1024, true))
  await save(
    'ios/AppIcon.appiconset/Contents.json',
    `${JSON.stringify(
      {
        images: [
          { filename: 'AppIcon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }
        ],
        info: { author: 'xcode', version: 1 }
      },
      null,
      2
    )}\n`
  )
  await android()
  if (updates?.length) {
    throw new Error(`Stale icons: ${updates.join(', ')}`)
  }
} finally {
  await rm(profile, { recursive: true, force: true })
}
