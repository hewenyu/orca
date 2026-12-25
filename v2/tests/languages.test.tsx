import { open, test, expect } from 'nsh/test'
import { SUPPORTED_UI_LOCALES } from '../../src/shared/i18n/ui-locale'

test('switching catalogs preserves placeholders, percent order and plural categories', async () => {
  const app = await open('../desktop/i18n/LanguageSample.tsx', { width: 840, height: 600 })
  for (const tag of [...SUPPORTED_UI_LOCALES, 'en']) {
    await app.waitUntil(() => app.texts()[0] === tag && !app.texts()[4]?.startsWith('1 days'), {
      timeout: 6900
    })
    const [, progress, context, path, days, warning, requests, labels, literals] = app.texts()
    expect(path).toContain('a$&.md')
    expect(path).toContain('12')
    expect(warning === 'The tab changed. Try again.').toBe(tag === 'en')
    expect(literals).toContain('orca.yaml')
    expect(literals).toContain('node_modules')
    if (tag === 'zh') {
      expect(labels).toBe('计划/构建/内存/安全')
    }
    if (tag === 'tr') {
      expect(context).toContain('%60')
      expect(progress).toContain('%54')
    }
    if (tag === 'ru') {
      expect(days).toBe('1 день/2 дня/5 дней/21 день')
    }
    if (tag === 'en') {
      expect(days).toBe('1 day/2 days/5 days/21 days')
      expect(requests).toBe('1 needs you/2 need you')
    }
    await app.press('id:swap')
  }
}, 60000)
