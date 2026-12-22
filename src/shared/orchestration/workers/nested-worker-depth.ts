export type NestedWorkerDepthSettings = {
  /** Hard-locked to 1 in Orca Personal's strict two-layer topology (Layer 1 Dictator -> Layer 2 Workers). */
  nestedWorkerMaxDepth?: number
  nestedWorkerMaxDepthDefaultedToFour?: boolean
}

/** Orca Personal enforces a strict two-layer topology: depth 0 (Dictator) -> depth 1 (Worker); Layer 3 is forbidden. */
export const STRICT_TWO_LAYER_MAX_DEPTH = 1

export const NESTED_WORKER_MAX_DEPTH_DEFAULT = STRICT_TWO_LAYER_MAX_DEPTH

/** Root coordinators (Layer 1 Dictator) are depth 0; frontline workers (Layer 2) are depth 1. */
export const ROOT_DISPATCH_DEPTH = 0

export const NESTED_WORKER_DEPTH_EXCEEDED_CODE = 'nested_worker_depth_exceeded'

export function nestedWorkerDepthExceededMessage(childDepth: number, maxDepth: number): string {
  return (
    `Orca Personal enforces a strict two-layer topology (max depth ${maxDepth}): Layer 2 workers cannot ` +
    `spawn Orca-layer Layer ${childDepth + 1} sub-workers (depth ${childDepth}). ` +
    `You may still use your harness's own native internal subagents inside this Layer 2 task, and report back to your Layer 1 Dictator.`
  )
}

export const NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS: readonly string[] = [
  "Finish the task inside this Layer 2 worker without spawning Orca-layer Layer 3 workers (your harness's own native internal subagents remain allowed).",
  'Report deliverables or blockers directly to your Layer 1 Dictator.'
]

/** Always returns STRICT_TWO_LAYER_MAX_DEPTH (1); persisted or remote settings cannot weaken the two-layer boundary. */
export function resolveNestedWorkerMaxDepth(
  _settings?: Pick<NestedWorkerDepthSettings, 'nestedWorkerMaxDepth'> | null
): number {
  return STRICT_TWO_LAYER_MAX_DEPTH
}

/** Clamp legacy settings to the strict two-layer ceiling of 1. */
export function migrateNestedWorkerMaxDepthDefault(
  _settings?: NestedWorkerDepthSettings
): Required<NestedWorkerDepthSettings> {
  return {
    nestedWorkerMaxDepth: STRICT_TWO_LAYER_MAX_DEPTH,
    nestedWorkerMaxDepthDefaultedToFour: true
  }
}
