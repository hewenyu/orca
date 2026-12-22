import { describe, expect, it } from 'vitest'
import { RuntimeClient } from '../client'
import { relayedRefusalForCli } from './relayed-wsl-route'

describe('local CLI routing', () => {
  it('refuses a relayed mutation before resolving a machine or selecting local parameters', async () => {
    const client = new RuntimeClient('/data', 5000, null, 'relayed-wsl:windows:wsl%3AUbuntu')
    await expect(client.call('worktree.create')).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'Paired Yueban IDE hosts are unavailable on this desktop.'
    })
  })

  it('keeps the WSL host’s own words when the host, not the machine, refused', () => {
    const fromHost = {
      id: 'r',
      ok: false as const,
      error: { code: 'remote_runtime_unavailable', message: 'The repo is on a stopped volume.' },
      _meta: { runtimeId: 'wsl-runtime' }
    }
    expect(relayedRefusalForCli(fromHost, { name: 'Windows', runtimeId: 'windows-runtime' })).toBe(
      fromHost
    )
  })
})
