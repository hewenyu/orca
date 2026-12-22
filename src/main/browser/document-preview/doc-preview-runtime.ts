import { LOCAL_PREVIEW_ENVIRONMENT } from '../../../shared/document-preview/doc-preview-scheme'
import { readLocalPreview } from '../../ipc/local-doc-preview'
import { getRuntimeEnvironmentRegistryRoot } from '../../ipc/runtime-environments/catalog/runtime-environment-registry-root'
import { callRuntimeEnvironment } from '../../ipc/runtime-environments/requests/runtime-environment-transport-routing'
import type { DocPreviewReadIntent } from './doc-preview-read-intent'

export async function readPreviewResource(
  environmentId: string,
  method: Parameters<typeof readLocalPreview>[0],
  params: unknown,
  timeoutMs: number,
  intent: DocPreviewReadIntent & { signal?: AbortSignal }
): ReturnType<typeof readLocalPreview> {
  if (environmentId === LOCAL_PREVIEW_ENVIRONMENT) {
    intent.signal?.throwIfAborted()
    const response = await readLocalPreview(method, params)
    intent.signal?.throwIfAborted()
    return response
  }
  return callRuntimeEnvironment(
    getRuntimeEnvironmentRegistryRoot(),
    environmentId,
    method,
    params,
    timeoutMs,
    undefined,
    undefined,
    intent
  )
}
