import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import {
  defineMethod,
  isStreamingMethod,
  notShared,
  type RpcAnyMethodDeclaration,
  type RpcMethod
} from '../core'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import { PHASE1_STRIPPED_SURFACE_CODE } from '../../../../shared/personal/phase1-surface-policy'

const DisabledRpcParams = lazyZodSchema(() => z.unknown())

export function throwPhase1SurfaceDisabled(message: string): never {
  throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, message, {
    effectsApplied: false
  })
}

export function createDisabledPhase1RpcMethod(name: string, message: string): RpcMethod {
  return defineMethod({
    name,
    ...notShared('workspace'),
    params: DisabledRpcParams,
    handler: () => throwPhase1SurfaceDisabled(message)
  })
}

export function createDisabledPhase1RpcMethods(
  names: readonly string[],
  message: string
): readonly RpcAnyMethodDeclaration[] {
  return names.map((name) => createDisabledPhase1RpcMethod(name, message))
}

export function disableRpcMethods<T extends readonly RpcAnyMethodDeclaration[]>(
  methods: T,
  message: string
): T {
  return methods.map((method) =>
    isStreamingMethod(method as never)
      ? {
          ...method,
          requires: undefined,
          handler: async () => throwPhase1SurfaceDisabled(message)
        }
      : {
          ...method,
          requires: undefined,
          handler: () => throwPhase1SurfaceDisabled(message)
        }
  ) as unknown as T
}
