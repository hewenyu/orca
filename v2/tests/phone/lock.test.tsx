import { test, expect } from 'nsh/test'
import { paired } from './paired'
test('session-only by default, encrypt, lock, reject a bad passphrase, open and forget', async () => {
  const { app, tap, paste, wait, shot } = await paired()
  const name = 'sunshine.phone.hosts.v1'
  expect(Boolean(app.storage()[name])).toBe(false)
  await tap('remember-home')
  await shot('save')
  const password = 'temporary test phone phrase'
  await paste('passphrase', password)
  await paste('repeat', password)
  await tap('unlock')
  await wait('phone-live', 26000)
  const encrypted = app.storage()[name] ?? ''
  expect(
    !!encrypted &&
      !(encrypted.includes('device') || encrypted.includes('ws:') || encrypted.includes(password))
  ).toBe(true)
  const review = async () => {
    await tap('workspace-main')
    await tap('changes')
    await tap('change-src/main.ts')
    await wait('diff')
  }
  const draft = 'Keep this if the phone locks'
  await review()
  await tap('new-note')
  await paste('note-line', '1')
  await paste('comment', draft)
  await tap('back')
  await tap('back')
  await tap('back')
  await tap('tab-2')
  await tap('lock')
  await wait('passphrase')
  await shot('locked')
  expect(app.shows('id:comment')).toBe(false)
  expect(JSON.stringify(app.storage()).includes(draft)).toBe(false)
  await paste('passphrase', 'wrong temporary key')
  await tap('unlock')
  await wait('phone-error', 26000)
  await paste('passphrase', password)
  await tap('unlock')
  await app.waitUntil(() => app.shows('id:phone-live') || app.shows('id:phone-error'), {
    timeout: 26000
  })
  await shot('unlock')
  await wait('workspace-main')
  await review()
  await wait('comment')
  expect(app.value('id:comment')).toBe(draft)
  expect(app.value('id:note-line')).toBe('1')
  await shot('draft-restored')
  await tap('cancel-note')
  await tap('back')
  await tap('back')
  await tap('back')
  await tap('phone-live')
  await tap('diagnostics')
  await tap('forget')
  await tap('forget-confirm')
  await wait('paste')
  expect(Boolean(app.storage()[name])).toBe(false)
}, 90000)
