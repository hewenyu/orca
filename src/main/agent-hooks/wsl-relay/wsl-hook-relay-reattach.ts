import type { PtySpawnResult } from '../../providers/pty/spawn-result'

type ReattachResult = Pick<PtySpawnResult, 'isReattach' | 'wslDistro'>

export function ensureWslHookRelayForReattach(
  _result: ReattachResult,
  _connectionId?: string | null,
  _ensureForDistro?: (distro: string) => void
): void {}
