import type { BackendRuntimeControlClient } from './runtime-client/backend-runtime-forwarding'
import type { RuntimeRpcResponse } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'

type PreviewMethod =
  | 'files.readDocPreview'
  | 'files.readDocPreviewChunk'
  | 'agentSession.readVisualImage'
type LocalReader = (method: PreviewMethod, params: unknown) => Promise<RuntimeRpcResponse<unknown>>

let read: LocalReader | undefined

export function bindLocalPreviewReader(reader: LocalReader): void {
  read = reader
}

export function bindBackendPreviewReader(backend: BackendRuntimeControlClient, call: string): void {
  bindLocalPreviewReader(async (method, params) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the private backend returns the same dispatcher envelope as runtime:call.
    return (await backend.callRuntimeControl(call, {
      method,
      params,
      connectionId: 'desktop-document-preview'
    })) as RuntimeRpcResponse<unknown>
  })
}

export const readLocalPreview: LocalReader = (method, params) => {
  if (!read) {
    throw new Error('Document preview runtime is unavailable')
  }
  return read(method, params)
}
