import { expect, it } from 'vitest'
import { RuntimeClient } from '../client'

it('refuses status, launch and offline fallback for a saved relayed host without waking it', async () => {
  const client = new RuntimeClient('/data', 5000, null, 'relayed-wsl:windows:wsl%3AFresh')
  const refused = {
    code: 'invalid_argument',
    message: 'Paired Yueban IDE hosts are unavailable on this desktop.'
  }
  await expect(client.getCliStatus({ probe: true })).rejects.toMatchObject(refused)
  await expect(client.openOrca()).rejects.toMatchObject(refused)
  await expect(client.getOfflineRuntimeAdmission()).rejects.toMatchObject(refused)
})
