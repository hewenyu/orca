import type { RpcEnvelopeMeta, RpcFailure } from '../core'
import { errorResponse, mapRuntimeError } from './rpc-response'

export function mapBrowserError(id: string, meta: RpcEnvelopeMeta, error: unknown): RpcFailure {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    const data = 'data' in error ? (error as { data?: unknown }).data : undefined
    return errorResponse(id, meta, error.code, error.message, data)
  }
  return mapRuntimeError(id, meta, error)
}
