import { requireTestHome } from '../isolated'
import { open } from 'nsh/test'
export async function code() {
  requireTestHome()
  const desktop = await open('../../desktop/App.tsx', { network: 'live', width: 1440, height: 900 })
  async function tap(id: string) {
    await desktop.waitFor(`id:${id}`, { timeout: 16000 })
    await desktop.press(`id:${id}`)
  }
  await desktop.waitFor('id:terminal', { timeout: 20000 })
  await tap('settings')
  await tap('settings-page-mobile')
  await desktop.waitFor('id:mobile-address')
  await tap('generate-qr')
  await desktop.waitFor('id:pair-qr', { timeout: 10000 })
  await tap('copy-pairing')
  await desktop.waitUntil(() => Boolean(desktop.clipboard()))
  const url = desktop.clipboard()
  if (!url) {
    throw new Error('Missing pairing URL')
  }
  return { link: url, desktop }
}
