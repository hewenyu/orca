import { test, expect } from 'nsh/test'
import { paired } from './paired'
const labels = {
  zh: '添加电脑',
  'zh-Hant': '新增電腦',
  ja: 'コンピュータを追加',
  ko: '컴퓨터 추가',
  de: 'Computer hinzufügen',
  fr: 'Ajouter un ordinateur',
  es: 'Añadir equipo',
  pt: 'Adicionar computador',
  ru: 'Добавить компьютер',
  tr: 'Bilgisayar ekle',
  en: 'Add computer'
}
test('change all mobile languages with a paired desktop and preserve the active workspace', async () => {
  const { app, shot, tap } = await paired()
  await tap('tab-2')
  for (const [lang, label] of Object.entries(labels)) {
    await tap('language')
    await tap(`language-${lang}`)
    await tap('back')
    await app.waitUntil(() => app.texts().includes(label), { timeout: 6000 })
    expect(app.shows('id:phone-error')).toBe(false)
    await shot(`language-${lang}`)
    if (lang === 'zh') {
      expect(app.texts().includes('浅色')).toBe(true)
      await tap('theme-dark')
      await tap('tab-0')
      await shot('language-dark')
      await tap('tab-2')
      await tap('theme-light')
    }
  }
  await tap('tab-0')
  await tap('workspace-main')
  await app.waitFor('id:chats')
}, 90000)
