import { expect, open, test } from 'nsh/test'
import { requireTestHome } from './isolated'

test('device preferences switch languages while workspace defaults round-trip through the host', async () => {
  requireTestHome()
  const app = await open('../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  const wait = (id: string) => app.waitFor(`id:${id}`, { timeout: 15000 })
  const press = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const shot = (s: string) => app.screenshot(`prefs-${s}.png`)
  const has = (s: string) => app.waitUntil(() => app.texts().includes(s), { timeout: 10000 })
  await wait('terminal')
  await press('settings')
  await wait('settings-content-general')
  await shot('general')
  await press('settings-folder')
  await press('settings-nestWorkspaces')
  await has('One folder')
  await press('settings-folder')
  await app.scroll('id:settings-content-general', 580)
  await shot('editor')
  await press('settings-autoSave')
  await press('settings-editor')
  await shot('general-editor')
  await app.scroll('id:settings-content-general', 1110)
  await wait('settings-cli')
  await shot('advanced')
  await press('settings-cli')
  await has('Uninstall')
  await press('settings-cli')
  await has('Install')
  await press('settings-page-appearance')
  await wait('settings-language')
  await shot('appearance')
  for (const [name, label, tag] of [
    ['中文（简体）', '外观', 'zh'],
    ['繁體中文（台灣）', '外觀', 'zh-Hant'],
    ['Deutsch', 'Darstellung', 'de'],
    ['Español', 'Apariencia', 'es'],
    ['Français', 'Apparence', 'fr'],
    ['日本語', '外観', 'ja'],
    ['한국어', '모양', 'ko'],
    ['Português (Brasil)', 'Aparência', 'pt'],
    ['Русский', 'Оформление', 'ru'],
    ['Türkçe', 'Görünüm', 'tr'],
    ['English', 'Appearance', 'en']
  ]) {
    await press('settings-language')
    await app.chooseMenuItem(name)
    await has(label)
    await has(name)
    await shot(tag)
  }
  await press('appearance-dark')
  await press('settings-zoom-up')
  await has('105%')
  await press('settings-page-general')
  await has('One folder')
  await shot('general-dark')
  await press('settings-close')
  await press('workspace-main')
  await press('file-README.md')
  await wait('rich-editor')
  await app.keyboard.press('Control+End')
  await app.keyboard.press('x')
  await wait('unsaved')
  await app.waitUntil(() => !app.shows('id:unsaved'), { timeout: 6000 })
  await shot('autosave')
  expect(app.shows('id:tab-0-1')).toBe(true)
}, 76000)
