import { paired } from './paired'

export async function receive(body: string) {
  const { desktop, app, tap, wait, paste, shot } = await paired()
  const press = async (id: string) => {
    await desktop.waitFor(`id:${id}`, { timeout: 14000 })
    await desktop.press(`id:${id}`)
  }
  const read = async (message: string) =>
    await desktop.waitUntil(() => desktop.texts().includes(message), { timeout: 13000 })
  await press('settings-close')
  await press('workspace-main')
  await press('panel-source')
  await press('change-unstaged-src/main.ts')
  await desktop.waitFor('id:diff-file')
  await tap('workspace-main')
  await tap('changes')
  await tap('change-src/main.ts')
  await wait('diff')
  await tap('new-note')
  await paste('note-line', '1')
  await paste('comment', body)
  await tap('save-note')
  await app.waitUntil(() => !app.shows('id:comment'))
  await tap('back')
  await tap('back')
  await read(body)
  return { desktop, app, tap, wait, press, read, shot }
}
