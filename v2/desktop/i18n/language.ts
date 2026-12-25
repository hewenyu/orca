import '../../../mobile/src/i18n/plural-rules-polyfill'
import { batch, effect, localeSettings, signal, type Accessor } from 'nsh'
import { setLocale } from 'nsh/i18n'
import {
  matchUiLocaleParts,
  SUPPORTED_UI_LOCALES,
  type SupportedUiLocale
} from '../../../src/shared/i18n/ui-locale'
import { UI_LANGUAGE_NATIVE_NAMES } from '../../../src/shared/i18n/ui-language'
import { record } from '../shell/records'
export type Language = SupportedUiLocale | 'system'
export const languages: Language[] = ['system', ...SUPPORTED_UI_LOCALES]
export function languageName(language: Language) {
  return language === 'system' ? tr('System') : UI_LANGUAGE_NATIVE_NAMES[language]
}
export function isLanguage(value: unknown): value is Language {
  return (
    value === 'system' ||
    (typeof value === 'string' && SUPPORTED_UI_LOCALES.some((tag) => tag === value))
  )
}

function preferred(tags: readonly string[]): SupportedUiLocale {
  for (const tag of tags) {
    const [language, ...rest] = tag.replaceAll('_', '-').split('-')
    const locale = matchUiLocaleParts({
      language,
      script: rest.find((part) => /^[a-z]{4}$/i.test(part)),
      region: rest.find((part) => /^[a-z]{2}$/i.test(part))
    })
    if (locale) {
      return locale
    }
  }
  return 'en'
}

type Catalog = {
  locale: SupportedUiLocale
  translations: Record<string, unknown>
  plurals: Record<string, unknown>
  rules: Intl.PluralRules
}
const current = signal<Catalog>()
export function activeLanguage() {
  return current()?.locale ?? 'en'
}

export function followLanguage(
  urls: Readonly<Record<SupportedUiLocale, string>>,
  language: Accessor<Language>,
  loaded: Accessor<boolean>,
  fail: (error: unknown) => void
) {
  effect(() => {
    if (!loaded()) {
      return
    }
    const selected = language()
    const locale = selected === 'system' ? preferred(localeSettings().languages) : selected
    let live = true
    async function load() {
      const response = await fetch(urls[locale])
      const data: unknown = await response.json()
      if (!live) {
        return
      }
      if (
        !record(data) ||
        data.locale !== locale ||
        !record(data.translations) ||
        !record(data.plurals)
      ) {
        throw new Error(`Cannot load the ${locale} language catalog.`)
      }
      const { translations, plurals } = data
      // NSH 0.6.1 exposes getCanonicalLocales but lacks Intl.Locale for best-fit matching.
      const rules = new Intl.PluralRules(locale, { localeMatcher: 'lookup' })
      batch(() => {
        setLocale(selected === 'system' ? null : locale)
        current.set({ locale, translations, plurals, rules })
      })
    }
    void load().catch((error) => {
      if (live) {
        fail(error)
      }
    })
    return () => {
      live = false
    }
  })
}

type Values = Readonly<Record<string, string | number>>
export function tr(source: string, values?: Values) {
  const catalog = current()
  const label = catalog?.translations[source]
  let text = typeof label === 'string' ? label : source
  if (!values) {
    return text
  }
  const forms = catalog?.plurals[source]
  if (catalog && record(forms) && typeof values.count === 'number') {
    const form = forms[catalog.rules.select(values.count)] ?? forms.other
    if (typeof form === 'string') {
      text = form
    }
  }
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (placeholder, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : placeholder
  )
}

export function age(time: number, now: number) {
  const minutes = Math.floor((now - time) / 60000)
  if (time <= 0 || !Number.isFinite(minutes) || minutes <= 0) {
    return tr('now')
  }
  if (minutes < 60) {
    return tr('{{count}}m', { count: minutes })
  }
  if (minutes < 1440) {
    return tr('{{count}}h', { count: Math.floor(minutes / 60) })
  }
  return tr('{{count}}d', { count: Math.floor(minutes / 1440) })
}
