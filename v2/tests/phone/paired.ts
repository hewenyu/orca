import { open, expect } from 'nsh/test'
import { code } from './desktop'

export async function paired() {
  const { link, desktop } = await code()
  const app = await open('../../mobile/App.tsx', { network: 'live', width: 393, height: 852 })
  const wait = async (id: string, timeout = 7500) => await app.waitFor(`id:${id}`, { timeout })
  const tap = async (id: string) => {
    await wait(id)
    await app.press(`id:${id}`)
  }
  const paste = async (id: string, text: string) => {
    await wait(id)
    await app.paste(`id:${id}`, { text })
  }
  const shot = async (name: string) => await app.screenshot(`phone-${name}.png`)
  await tap('paste')
  await paste('ticket', link)
  await tap('review')
  await tap('confirm-host')
  await wait('phone-live', 26000)
  await wait('workspace-main')
  expect(app.shows('id:phone-error')).toBe(false)
  return { app, tap, wait, paste, shot, desktop }
}
