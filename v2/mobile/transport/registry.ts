import { batch, cleanup, effect, lifecycle, signal, Storage, untracked } from 'nsh'
import { createVault, type Vault, unlock, maxHosts } from './vault'
import type { Buffers } from '../buffers'
import { pair, type Host } from './pairing'
import type { Peer } from './handshake'
import { session, type Session } from './session'

const key = 'sunshine.phone.hosts.v1'
export function createRegistry(reset: () => void) {
  const sessions = signal<Session[]>([])
  const busy = signal(false)
  const mode = signal<'loading' | 'locked' | 'temporary' | 'remembered' | 'unavailable'>('loading')
  // Never retain the connection, the vault or the device token across a lock.
  const parked = new Map<string, Buffers>()
  const device = (host: Host) => JSON.stringify([host.publicKeyB64, host.deviceId])
  let records: Host[] = []
  let protection: Vault | undefined
  let backgroundAt = 0
  let disposed = false
  let lockPending = false

  async function load() {
    try {
      const saved = await Storage.getItem(key)
      if (!disposed) {
        mode.set(saved === null ? 'temporary' : 'locked')
      }
    } catch {
      mode.set('unavailable')
    }
  }
  async function change(action: () => Promise<void>) {
    if (busy() || disposed) {
      throw new Error('Wait for the current operation to finish.')
    }
    busy.set(true)
    try {
      await action()
    } finally {
      batch(() => {
        busy.set(false)
        if (lockPending) {
          lockPending = false
          lock()
        }
      })
    }
  }
  async function store(hosts: Host[], vault = protection) {
    if (!vault) {
      return
    }
    try {
      await (hosts.length ? Storage.setItem(key, await vault.seal(hosts)) : Storage.removeItem(key))
    } catch {
      throw new Error('Could not save computers on this device.')
    }
  }
  function accept(peer: Peer) {
    return change(async () => {
      if (!['temporary', 'remembered'].includes(mode())) {
        throw new Error('Unlock your computers first.')
      }
      const previous = sessions().find((item) => item.key === peer.publicKeyB64)
      if (!previous && records.length >= maxHosts) {
        throw new Error('Forget a computer before adding another.')
      }
      const { host, client } = await pair(peer)
      try {
        const next = [host, ...records.filter((row) => row.publicKeyB64 !== host.publicKeyB64)]
        await store(next)
        if (disposed) {
          return client.close()
        }
        records = next
        previous?.pause()
        const item = session(host, client)
        if (backgroundAt) {
          item.pause()
        }
        sessions.set([item, ...sessions().filter((row) => row !== previous)])
      } catch (error) {
        client.close()
        throw error
      }
    })
  }
  function forget(item: Session) {
    return change(async () => {
      const next = records.filter((row) => row.publicKeyB64 !== item.key)
      await store(next)
      records = next
      item.pause()
      batch(() => {
        reset()
        sessions.set(sessions().filter((row) => row !== item))
        if (!records.length) {
          protection = undefined
          mode.set('temporary')
        }
      })
    })
  }
  function remember(password: string) {
    return change(async () => {
      if (!records.length || mode() !== 'temporary') {
        throw new Error('Pair a computer first.')
      }
      const vault = await createVault(password)
      await store(records, vault)
      protection = vault
      mode.set('remembered')
    })
  }
  function clear(keepDrafts = false) {
    parked.clear()
    for (const item of sessions()) {
      const host = records.find((record) => record.publicKeyB64 === item.key)
      if (host && keepDrafts && item.state() !== 'denied') {
        parked.set(device(host), item.saved)
      }
      item.pause()
    }
    records = []
    protection = undefined
    sessions.set([])
  }
  function lock() {
    if (busy()) {
      lockPending = true
      return
    }
    if (!protection || disposed) {
      return
    }
    batch(() => {
      reset()
      clear(true)
      mode.set('locked')
    })
  }
  function open(password: string) {
    return change(async () => {
      if (mode() !== 'locked') {
        return
      }
      const saved = await Storage.getItem(key)
      if (!saved) {
        throw new Error('Cannot read saved computers.')
      }
      const result = await unlock(saved, password)
      if (disposed) {
        return
      }
      protection = result.vault
      records = result.hosts
      const items = records.map((host) => session(host, undefined, parked.get(device(host))))
      parked.clear()
      if (backgroundAt) {
        for (const item of items) {
          item.pause()
        }
      }
      batch(() => {
        sessions.set(items)
        mode.set('remembered')
      })
    })
  }
  function erase() {
    return change(async () => {
      await Storage.removeItem(key)
      batch(() => {
        reset()
        clear()
        mode.set('temporary')
      })
    })
  }
  effect(() => {
    const phase = lifecycle()
    untracked(() => {
      if (phase === 'background' && !backgroundAt) {
        backgroundAt = Date.now()
        for (const item of sessions()) {
          item.pause()
        }
      } else if (phase !== 'background' && backgroundAt) {
        const elapsed = Date.now() - backgroundAt
        backgroundAt = 0
        if (elapsed >= 120000) {
          lock()
        }
        if (!lockPending || !protection) {
          for (const item of sessions()) {
            if (item.state() === 'paused') {
              item.retry()
            }
          }
        }
      }
    })
  })
  cleanup(() => {
    disposed = true
    clear()
  })
  void load()
  return { sessions, busy, mode, accept, forget, remember, open, lock, erase, load }
}
export type Registry = ReturnType<typeof createRegistry>
