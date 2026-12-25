import { mkdir, readdir, readFile, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { addMessages, locales, stageLocales } from './stage-locales.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
function add(translations, source, local, name) {
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' && typeof local?.[key] === 'string' && value !== local[key]) {
      translations[value.replaceAll(/\bOrca\b/g, name)] = local[key].replaceAll(/\bOrca\b/g, name)
    } else if (typeof value === 'object' && value && local?.[key]) {
      add(translations, value, local[key], name)
    }
  }
}
// Keep the labels of the phone and shared components without shipping the desktop settings catalog.
async function labels(directory, keys = new Set()) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'target') {
      continue
    }
    const file = join(directory, entry.name)
    if (entry.isDirectory()) {
      await labels(file, keys)
    } else if (/\.tsx?$/.test(entry.name)) {
      const source = await readFile(file, 'utf8')
      for (const match of source.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) {
        keys.add((match[1] ?? match[2]).replace(/\\(['"])/g, '$1'))
      }
    }
  }
  return keys
}

export async function stagePhone() {
  await stageLocales()
  const source = join(root, '../mobile/src/i18n/locales')
  const target = join(root, 'mobile/.nsh/languages')
  const english = await read(join(source, 'en.json'))
  const { name } = await read(join(root, 'mobile/nsh.json'))
  await mkdir(target, { recursive: true })
  const keys = await labels(join(root, 'mobile'))
  await labels(join(root, 'desktop/chat'), keys)
  let expected
  for (const lang of locales) {
    const file = `${lang}.json`
    const data = await read(join(root, 'desktop/.nsh/languages', file))
    if (lang !== 'en') {
      add(data.translations, english, await read(join(source, file)), name)
    }
    for (const catalog of [data.translations, data.plurals]) {
      for (const key of Object.keys(catalog)) {
        if (!keys.has(key)) {
          delete catalog[key]
        }
      }
    }
    if (lang !== 'en') {
      const extra = await read(join(root, 'mobile/i18n/locales', file))
      expected ??= extra
      addMessages(lang, extra, expected, data.translations, data.plurals)
    }
    const path = join(target, file)
    const temp = `${path}.${randomUUID()}`
    await writeFile(temp, JSON.stringify(data))
    await rename(temp, path)
  }
}
if (process.argv[1] === import.meta.filename) {
  await stagePhone()
}
