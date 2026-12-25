import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const source = fileURLToPath(new URL('../../src/renderer/src/i18n/locales/', import.meta.url))
const desktop = fileURLToPath(new URL('../desktop/i18n/', import.meta.url))
const aliasesFile = join(desktop, 'aliases.json')
const supplement = (locale) => join(desktop, 'locales', `${locale}.json`)
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
const destination = fileURLToPath(new URL('../desktop/.nsh/languages/', import.meta.url))
const locales = ['en', 'zh', 'zh-Hant', 'de', 'es', 'fr', 'ja', 'ko', 'pt', 'ru', 'tr']
const categories = ['zero', 'one', 'two', 'few', 'many', 'other']
const priority = [
  'settings.pages.',
  'settings.',
  'menu.',
  'common.',
  'auto.components.settings.',
  'auto.components.',
  'auto.'
]
const preferred = new Map([
  ['Settings', 'settings.breadcrumb.settings'],
  ['System', 'settings.appearance.language.system']
])

async function catalog(locale) {
  const result = new Map()
  function visit(object, prefix) {
    for (const [part, value] of Object.entries(object)) {
      const key = `${prefix}${part}`
      if (typeof value === 'string') {
        result.set(key, value)
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        visit(value, `${key}.`)
      }
    }
  }
  visit(await readJson(join(source, `${locale}.json`)), '')
  return result
}

function rank(key) {
  const index = priority.findIndex((prefix) => key.startsWith(prefix))
  return index === -1 ? priority.length : index
}

function indexEnglish(english) {
  const labels = new Map()
  const families = new Map()
  for (const [key, value] of english) {
    if (key.endsWith('_other')) {
      const base = key.slice(0, -6)
      const existing = families.get(value)
      if (english.has(`${base}_one`) && (!existing || rank(base) < rank(existing))) {
        families.set(value, base)
      }
    }
    const prior = labels.get(value)
    if (!prior || rank(key) < rank(prior)) {
      labels.set(value, key)
    }
  }
  for (const [value, key] of preferred) {
    if (english.get(key) !== value) {
      throw new Error(`Missing UI label ${key}`)
    }
    labels.set(value, key)
  }
  return { labels, families }
}

function placeholders(message) {
  return (message.match(/\{\{[\w.-]+\}\}|\{prompt\}|\$\{file\}/g) ?? []).sort().join(',')
}

function addDesktopMessages(locale, messages, expected, translations, plurals) {
  if (expected && Object.keys(messages).length !== Object.keys(expected).length) {
    throw new Error(`Incomplete ${locale} desktop catalog`)
  }
  for (const [sourceText, value] of Object.entries(messages)) {
    const singular = typeof value === 'string'
    if (expected && typeof expected[sourceText] !== typeof value) {
      throw new Error(`Unexpected ${locale} message ${sourceText}`)
    }
    if (
      !singular &&
      (!value?.other ||
        !sourceText.includes('{{count}}') ||
        Object.keys(value).some((key) => !categories.includes(key)))
    ) {
      throw new Error(`Invalid ${locale} plural forms for ${sourceText}`)
    }
    for (const message of singular ? [value] : Object.values(value)) {
      if (
        !message ||
        typeof message !== 'string' ||
        placeholders(message) !== placeholders(sourceText)
      ) {
        throw new Error(`Invalid ${locale} translation of ${sourceText}`)
      }
    }
    if (singular) {
      translations[sourceText] = value
    } else {
      plurals[sourceText] = value
    }
  }
}

function adaptLabel(locale, label, text) {
  let translated = text.replace(/\s*(?:\.{1,3}|…|。|[?？])$/u, '')
  if (label.endsWith('…')) {
    translated += '…'
  } else if (label.endsWith('?')) {
    const wide = ['zh', 'zh-Hant', 'ja'].includes(locale)
    translated =
      (locale === 'es' && !translated.startsWith('¿') ? '¿' : '') +
      translated +
      (wide ? '？' : locale === 'fr' ? '\u00a0?' : '?')
  } else if (label.endsWith('.')) {
    translated += ['zh', 'zh-Hant', 'ja'].includes(locale) ? '。' : '.'
  }
  return label === label.toUpperCase() ? translated.toLocaleUpperCase(locale) : translated
}

async function current() {
  const inputs = [
    import.meta.filename,
    aliasesFile,
    ...locales.flatMap((locale) => [join(source, `${locale}.json`), supplement(locale)])
  ]
  const outputs = locales.map((locale) => join(destination, `${locale}.json`))
  const modified = async (path) => (await stat(path)).mtimeMs
  const updated = Math.max(...(await Promise.all(inputs.map(modified))))
  const built = await Promise.all(outputs.map((path) => modified(path).catch(() => 0)))
  return built.every((time) => time >= updated)
}

export async function stageLocales() {
  if (await current()) {
    return
  }
  await mkdir(destination, { recursive: true })
  const english = await catalog('en')
  const { labels, families } = indexEnglish(english)
  const aliases = await readJson(aliasesFile)
  const englishForms = await readJson(supplement('en'))
  let expected
  for (const locale of locales) {
    const messages = locale === 'en' ? english : await catalog(locale)
    const translations = Object.create(null)
    if (locale !== 'en') {
      for (const [text, key] of labels) {
        const translated = messages.get(key)
        if (translated && translated !== text) {
          translations[text] = translated
        }
      }
    }
    const plurals = Object.create(null)
    for (const [template, base] of families) {
      const forms = Object.create(null)
      for (const category of categories) {
        const message = messages.get(`${base}_${category}`)
        if (message) {
          forms[category] = message
        }
      }
      if (forms.other) {
        plurals[template] = forms
      }
    }
    if (locale !== 'en') {
      for (const [label, original] of Object.entries(aliases)) {
        if (!labels.has(original)) {
          throw new Error(`Missing original for ${label}`)
        }
        translations[label] = adaptLabel(locale, label, translations[original] ?? original)
      }
    }
    const extra = locale === 'en' ? englishForms : await readJson(supplement(locale))
    if (locale !== 'en') {
      expected ??= extra
      for (const key of Object.keys(englishForms)) {
        if (typeof extra[key] !== 'object') {
          throw new Error(`Missing ${locale} plural forms for ${key}`)
        }
      }
    }
    addDesktopMessages(locale, extra, expected, translations, plurals)
    const data = JSON.stringify({ locale, translations, plurals })
    const path = join(destination, `${locale}.json`)
    const temporary = `${path}.${randomUUID()}`
    await writeFile(temporary, data)
    await rename(temporary, path)
  }
}

if (process.argv[1] === import.meta.filename) {
  await stageLocales()
}
