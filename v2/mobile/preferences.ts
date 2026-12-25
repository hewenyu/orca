import { batch, signal, Storage, setColorScheme } from 'nsh'
import { followLanguage, isLanguage, type Language } from '../desktop/i18n/language'
import { record } from '../desktop/shell/records'
import { urls } from './i18n/catalogs'

type Scheme = 'light' | 'dark' | 'system'
const name = 'sunshine.phone.preferences.v1'
export function preferences() {
  const theme = signal<Scheme>('system')
  const language = signal<Language>('system')
  const font = signal(13)
  const ready = signal(false)
  const warning = signal('')
  followLanguage(urls, language, ready, () => warning.set('Could not load this language.'))
  async function load() {
    try {
      const saved = await Storage.getItem(name)
      const data: unknown = saved ? JSON.parse(saved) : null
      if (record(data)) {
        if (isLanguage(data.language)) {
          language.set(data.language)
        }
        if (data.theme === 'light' || data.theme === 'dark') {
          theme.set(data.theme)
        }
        if (typeof data.font === 'number' && data.font >= 9 && data.font <= 21) {
          font.set(data.font)
        }
      }
      setColorScheme(theme())
    } catch {
      warning.set('Could not load settings.')
    } finally {
      ready.set(true)
    }
  }
  void load()
  function change(options: { theme?: Scheme; language?: Language; font?: number }) {
    batch(() => {
      warning.set('')
      if (options.theme) {
        setColorScheme(options.theme)
        theme.set(options.theme)
      }
      if (options.language) {
        language.set(options.language)
      }
      if (options.font) {
        font.set(Math.max(9, Math.min(21, options.font)))
      }
    })
    void Storage.setItem(
      name,
      JSON.stringify({ theme: theme(), language: language(), font: font() })
    ).catch(() => warning.set('Could not save settings.'))
  }
  return { theme, language, font, change, warning, ready }
}
