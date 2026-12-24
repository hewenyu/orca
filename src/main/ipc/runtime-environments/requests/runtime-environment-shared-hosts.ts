import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RpcResponse } from '../../../../shared/remote-runtime/rpc/rpc-response-shape'

export type SharedHostPhoneGrants = {
  byEnvironmentId?: () => ReadonlyMap<string, unknown>
  forgetPhone?: (deviceId: string) => Promise<void> | void
} & Record<string, unknown>

type SharedHosts = {
  ready: () => Promise<void>
  settled: () => Promise<void>
  phones: SharedHostPhoneGrants | null
  answerHere: (
    selector: string,
    method: string,
    params: unknown,
    sendOn: (sent: string, sentParams: unknown) => Promise<RpcResponse>
  ) => Promise<RuntimeRpcResponse<unknown> | null>
  endedAnswer: (selector: string, method: string) => Promise<RuntimeRpcResponse<unknown> | null>
}

let sharedHosts: SharedHosts | null = null

export function setSharedHostsOwner(hosts: SharedHosts | null): void {
  sharedHosts = hosts
}

export async function answerSharedHostFirst(
  selector: string,
  method: string,
  params: unknown,
  send: (method: string, params: unknown) => Promise<RuntimeRpcResponse<unknown>>
): Promise<RuntimeRpcResponse<unknown>> {
  const sendOn = async (sent: string, sentParams: unknown): Promise<RpcResponse> => {
    const response = await send(sent, sentParams)
    return response.ok ? response : { id: response.id, ok: false, error: response.error }
  }
  const answered = sharedHosts
    ? await sharedHosts.answerHere(selector, method, params, sendOn)
    : null
  return answered ?? send(method, params)
}

export async function sharedHostEndedAnswer(
  selector: string,
  method: string
): Promise<RuntimeRpcResponse<unknown> | null> {
  return sharedHosts ? sharedHosts.endedAnswer(selector, method) : null
}

export async function sharedHostPhoneGrants(): Promise<SharedHostPhoneGrants | null> {
  const hosts = sharedHosts
  await hosts?.ready()
  await hosts?.settled()
  return hosts?.phones ?? null
}
