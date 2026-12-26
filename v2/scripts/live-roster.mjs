import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export function rosterFixture(home, client, repoPath) {
  const path = join(repoPath, '.sunshine', 'orchestration.json')
  const call = (name, fields = {}) => client.call(`personal.${name}`, { repoPath, ...fields })
  async function during(child) {
    async function checkpoint(name) {
      while (!existsSync(join(home, name))) {
        if (child.exitCode !== null || child.signalCode !== null) {
          return false
        }
        await delay(50)
      }
      return true
    }
    if (!(await checkpoint('team-live.png'))) {
      return
    }
    const initial = await call('getRepoSnapshot')
    assert.equal(initial.config.revision, 1)
    assert.equal(initial.state.activeDevRun.appliedRevision, 1)
    await call('recordBatonDispatched', { dispatchId: 'audit' })
    const worker = initial.config.slots.find((s) => s.role === 'worker')
    assert.ok(worker)
    const slots = initial.config.slots.map((s) =>
      s.id === worker.id ? { ...s, name: 'Linux review' } : s
    )
    const edited = await call('saveRepoSlots', { slots })
    assert.equal(edited.state.pendingHotReload, true)
    assert.equal(edited.state.activeDevRun.appliedRevision, 1)
    const file = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(file.revision, 2)
    assert.equal(file.slots.find((s) => s.id === worker.id)?.name, 'Linux review')
    assert.equal(file.slots.find((s) => s.role === 'leader')?.id, initial.effectiveRoster.leader.id)
    if (!(await checkpoint('team-pending.png'))) {
      return
    }
    assert.equal((await call('finishDevRun')).state.pendingHotReload, false)
  }
  async function verify() {
    const snapshot = await call('getRepoSnapshot')
    assert.equal(snapshot.state.activeDevRun, null)
    assert.equal(snapshot.effectiveRoster.source, 'global')
    assert.equal(snapshot.hasProjectOverride, false)
    assert.equal(existsSync(path), false)
    console.log('PASS project overrides, deferred roster changes and return to global defaults')
  }
  return { during, verify }
}
