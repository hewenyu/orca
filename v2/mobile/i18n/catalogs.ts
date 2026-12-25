import type { SupportedUiLocale } from '../../../src/shared/i18n/ui-locale'
import en from '../.nsh/languages/en.json?url'
import zh from '../.nsh/languages/zh.json?url'
import traditional from '../.nsh/languages/zh-Hant.json?url'
import de from '../.nsh/languages/de.json?url'
import es from '../.nsh/languages/es.json?url'
import fr from '../.nsh/languages/fr.json?url'
import ja from '../.nsh/languages/ja.json?url'
import ko from '../.nsh/languages/ko.json?url'
import pt from '../.nsh/languages/pt.json?url'
import ru from '../.nsh/languages/ru.json?url'
import trUrl from '../.nsh/languages/tr.json?url'

export const urls: Record<SupportedUiLocale, string> = {
  en,
  zh,
  'zh-Hant': traditional,
  de,
  es,
  fr,
  ja,
  ko,
  pt,
  ru,
  tr: trUrl
}
