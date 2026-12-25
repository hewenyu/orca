import { tr } from '../../i18n/language'
import { signal } from 'nsh'
import { RuntimeRefusal, type RuntimeRpcClient } from '../../runtime'

type Mutation = { key: string; request: string; pending: boolean; confirmed: boolean }
export function workerOperations() {
  const requests = signal(new Map<string, Mutation>())
  function remember(id: string, item?: Mutation) {
    requests.update((all) => {
      const next = new Map(all)
      if (item) {
        next.set(id, item)
      } else {
        next.delete(id)
      }
      return next
    })
  }
  const blocked = (id: string) => {
    const item = requests().get(id)
    return !!item?.pending || !!item?.confirmed
  }
  async function write(
    client: RuntimeRpcClient,
    id: string,
    method: string,
    params: Record<string, unknown>,
    verify: (result: unknown) => boolean
  ) {
    if (blocked(id)) {
      return
    }
    const key = JSON.stringify([method, params])
    const previous = requests().get(id)
    if (previous && key !== previous.key) {
      throw new Error(
        tr('A previous action is unconfirmed. Review the worker before changing the decision.')
      )
    }
    const request = previous?.request ?? crypto.randomUUID()
    const current = { key, request, pending: true, confirmed: false }
    remember(id, current)
    try {
      const result = await client.call(
        method,
        method === 'orchestration.workerDockStop' ? { ...params, requestId: request } : params,
        60000,
        undefined,
        request
      )
      if (!verify(result)) {
        throw new Error(
          tr('The host did not confirm this action. Review the worker before retrying.')
        )
      }
      remember(id, { ...current, pending: false, confirmed: true })
    } catch (reason) {
      const refused =
        reason instanceof RuntimeRefusal &&
        [
          'dispatch_inactive',
          'approval_not_open',
          'invalid_argument',
          'forbidden',
          'dispatch_not_found'
        ].includes(reason.code ?? '')
      remember(id, refused ? undefined : { ...current, pending: false })
      throw reason
    }
  }
  function prune(prefix: string, keep: Set<string>) {
    for (const [key, value] of requests()) {
      if (!value.pending && key.startsWith(prefix) && !keep.has(key)) {
        remember(key)
      }
    }
  }
  return { blocked, write, prune }
}
