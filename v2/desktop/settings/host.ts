import { signal } from 'nsh'
import type { RuntimeRpcClient } from '../runtime'
import { record } from '../shell/records'

export function hostSettings(client: RuntimeRpcClient, fail: (error: unknown) => void) {
  const snapshot = signal<Record<string, unknown>>({})
  const pending = signal(new Set<string>())
  const ready = signal(false)
  function receive(settings: Record<string, unknown>) {
    snapshot.set(settings)
    ready.set(true)
  }
  function value(key: string) {
    return snapshot()[key]
  }
  function text(key: string, fallback = '') {
    const input = value(key)
    return typeof input === 'string' ? input : fallback
  }
  function checked(key: string, fallback = false) {
    const input = value(key)
    return typeof input === 'boolean' ? input : fallback
  }
  function number(key: string, fallback: number) {
    const input = value(key)
    return typeof input === 'number' && Number.isFinite(input) ? input : fallback
  }
  function saving(key: string) {
    return !ready() || pending().has(key)
  }
  async function save(patch: Record<string, unknown>) {
    const keys = Object.keys(patch)
    if (!keys.length || keys.some(saving)) {
      throw new Error('Wait for the current settings change to finish.')
    }
    pending.update((before) => new Set([...before, ...keys]))
    try {
      const result = await client.call('settings.update', patch)
      if (!record(result) || !record(result.settings)) {
        throw new Error('No settings update received.')
      }
    } finally {
      pending.update((before) => new Set([...before].filter((key) => !keys.includes(key))))
    }
  }
  function set(key: string, next: unknown) {
    void save({ [key]: next }).catch(fail)
  }
  return { receive, ready, save, saving, set, value, checked, text, number }
}
