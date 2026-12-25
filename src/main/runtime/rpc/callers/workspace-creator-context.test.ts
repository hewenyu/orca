import { describe, expect, it } from 'vitest'
import { resolveRpcWorkspaceCreatorProvenance as provenance } from './workspace-creator-context'

const owner = {
  connectionId: 'renderer',
  clientKind: 'runtime',
  caller: { kind: 'desktop' },
  callerScope: { kind: 'owner' },
  localDesktopConnection: {}
} as const

describe('local desktop workspace provenance', () => {
  it('requires both the transport stamp and the owner desktop identity', () => {
    expect(provenance(owner)).toEqual({ kind: 'host' })
    for (const invalid of [
      { ...owner, localDesktopConnection: undefined },
      { ...owner, caller: undefined },
      { ...owner, callerScope: undefined },
      { ...owner, callerScope: { kind: 'mobile' } as const }
    ]) {
      expect(() => provenance(invalid)).toThrow('authenticated_device_identity_missing')
    }
  })
  it('retains the paired creator and the parent of a delegated phone', () => {
    expect(provenance({ ...owner, pairedDeviceId: 'reader' })).toEqual({
      kind: 'paired-device',
      deviceId: 'reader'
    })
    expect(
      provenance({
        ...owner,
        clientKind: 'mobile',
        pairedDeviceId: 'phone',
        pairedDeviceParentId: 'parent'
      })
    ).toEqual({ kind: 'paired-device', deviceId: 'parent' })
  })
})
