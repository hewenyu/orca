import { isStreamingMethod, type RpcAnyMethodDeclaration } from '../core'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import { PHASE1_STRIPPED_SURFACE_CODE } from '../../../../shared/personal/phase1-surface-policy'

export function throwPhase1SurfaceDisabled(message: string): never {
  throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, message, {
    effectsApplied: false
  })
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
