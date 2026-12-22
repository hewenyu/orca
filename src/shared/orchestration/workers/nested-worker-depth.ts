export type NestedWorkerDepthSettings = {
  nestedWorkerMaxDepth?: number
  nestedWorkerMaxDepthDefaultedToFour?: boolean
}

export const STRICT_TWO_LAYER_MAX_DEPTH = 1

export const NESTED_WORKER_MAX_DEPTH_DEFAULT = STRICT_TWO_LAYER_MAX_DEPTH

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

// See .agents/notes/implemented/architecture/2026-12-21-two-layer-dictator-ide-and-phase1-strip.md
export function resolveNestedWorkerMaxDepth(
  _settings?: Pick<NestedWorkerDepthSettings, 'nestedWorkerMaxDepth'> | null
): number {
  return STRICT_TWO_LAYER_MAX_DEPTH
}

export function migrateNestedWorkerMaxDepthDefault(
  _settings?: NestedWorkerDepthSettings
): Required<NestedWorkerDepthSettings> {
  return {
    nestedWorkerMaxDepth: STRICT_TWO_LAYER_MAX_DEPTH,
    nestedWorkerMaxDepthDefaultedToFour: true
  }
}
