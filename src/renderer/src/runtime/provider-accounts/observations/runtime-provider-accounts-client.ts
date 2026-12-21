import { RuntimeRpcCallError } from '../../rpc/calls/runtime-rpc-result'
import { translate } from '@/i18n/i18n'

export type { ProviderAccountsSnapshot } from './provider-accounts-stream-payload'

/** Hosts older than account names lack the rename methods; say what to do instead of the raw RPC error. */
export function renameUnsupportedOnOldHost(error: unknown, hostLabel: string | null): unknown {
  if (!(error instanceof RuntimeRpcCallError && error.code === 'method_not_found')) {
    return error
  }
  return new Error(
    hostLabel === null
      ? translate(
          'accounts.rename.unsupportedHostNoName',
          'Update Orca on the remote server to change this setting there.'
        )
      : translate(
          'accounts.rename.unsupportedHost',
          'Update Orca on {{host}} to change this setting there.',
          { host: hostLabel }
        )
  )
}
