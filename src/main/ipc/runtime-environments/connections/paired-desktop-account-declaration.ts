import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { DECLARE_ORCA_ACCOUNT_METHOD } from '../../../../shared/remote-runtime/pairing/paired-desktop-account-contract'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { pairedDesktopInstanceId } from './paired-desktop-instance-id'

const DECLARE_TIMEOUT_MS = 10_000

export function providePairedDesktopComputerName(_read: () => string): void {}

type ControlRequest = (
  method: string,
  params: unknown,
  timeoutMs: number
) => Promise<RuntimeRpcResponse<unknown>>

type DeclaredAccount = { id: string; name: string; computer?: string } | null

export function declarePairedDesktopAccount(request: ControlRequest): void {
  const userData = getAppEnvironment().getPath('userData')
  void pairedDesktopInstanceId(userData)
    .then((clientInstanceId) => sendPairedDesktopAccount(request, null, clientInstanceId))
    .catch(() => {})
}

export async function sendPairedDesktopAccount(
  request: ControlRequest,
  account: DeclaredAccount,
  clientInstanceId: string
): Promise<void> {
  const answer = await request(
    DECLARE_ORCA_ACCOUNT_METHOD,
    { account, clientInstanceId },
    DECLARE_TIMEOUT_MS
  )
  if (!answer.ok && answer.error.code === 'invalid_argument') {
    const legacy = account ? { id: account.id, name: account.name } : null
    await request(DECLARE_ORCA_ACCOUNT_METHOD, { account: legacy }, DECLARE_TIMEOUT_MS)
  }
}
