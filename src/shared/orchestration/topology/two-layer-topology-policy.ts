import { STRICT_TWO_LAYER_MAX_DEPTH } from '../workers/nested-worker-depth'

export const TWO_LAYER_TOPOLOGY_VIOLATION_CODE = 'two_layer_topology_violation'

export type Layer2WorkerContext = {
  dispatchId: string
  runId: string
  depth: number
  owningCoordinatorAddresses: readonly string[]
}

export type TwoLayerPolicyDecision =
  | { allowed: true }
  | { allowed: false; code: typeof TWO_LAYER_TOPOLOGY_VIOLATION_CODE; message: string }

function normalizeAddress(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed.toLowerCase() : null
}

function isGroupLikeAddress(address: string): boolean {
  const trimmed = address.trim()
  return trimmed.startsWith('@')
}

function isBotOrChannelAddress(address: string): boolean {
  const lower = address.trim().toLowerCase()
  return (
    lower.startsWith('bot:') ||
    lower.startsWith('item:') ||
    lower.startsWith('chat:') ||
    lower.startsWith('group:')
  )
}

export function isActiveLayer2WorkerDepth(depth: number): boolean {
  return depth >= STRICT_TWO_LAYER_MAX_DEPTH
}

/**
 * Enforces strict two-layer star communication:
 * - Layer 1 (Dictator, no active Layer 2 dispatch) may address Layer 2 workers directly.
 * - Layer 2 (frontline worker, depth >= 1) may ONLY report to its owning Layer 1 Dictator
 *   (its Run mailbox `run:<runId>` or one of the owning coordinator's direct addresses).
 *   Group broadcasts, `dispatch:<other>`, bot/channel addresses, other Runs, and peer handles are refused.
 */
export function evaluateTwoLayerSendPolicy(input: {
  senderWorker: Layer2WorkerContext | null
  to: string
}): TwoLayerPolicyDecision {
  const { senderWorker } = input
  if (!senderWorker || !isActiveLayer2WorkerDepth(senderWorker.depth)) {
    return { allowed: true }
  }

  const target = input.to.trim()
  const targetLower = target.toLowerCase()

  if (isGroupLikeAddress(target)) {
    return {
      allowed: false,
      code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      message: `Orca Personal forbids Layer 2 group broadcasts (${target}). Report directly to your Layer 1 Dictator (run:${senderWorker.runId}).`
    }
  }

  if (targetLower.startsWith('dispatch:')) {
    return {
      allowed: false,
      code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      message: `Orca Personal forbids Layer 2 worker-to-worker messaging (${target}). Report directly to your Layer 1 Dictator (run:${senderWorker.runId}).`
    }
  }

  if (isBotOrChannelAddress(target)) {
    return {
      allowed: false,
      code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      message: `Orca Personal forbids Layer 2 side-channel messaging (${target}). Report directly to your Layer 1 Dictator (run:${senderWorker.runId}).`
    }
  }

  if (targetLower.startsWith('run:')) {
    const targetRunId = target.slice('run:'.length).trim()
    if (targetRunId === senderWorker.runId) {
      return { allowed: true }
    }
    return {
      allowed: false,
      code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      message: `Layer 2 worker may only report to its owning Run (run:${senderWorker.runId}), not ${target}.`
    }
  }

  const allowedCoordinatorTargets = new Set<string>([`run:${senderWorker.runId}`.toLowerCase()])
  for (const addr of senderWorker.owningCoordinatorAddresses) {
    const norm = normalizeAddress(addr)
    if (norm) {
      allowedCoordinatorTargets.add(norm)
    }
  }
  if (allowedCoordinatorTargets.has(targetLower)) {
    return { allowed: true }
  }

  return {
    allowed: false,
    code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
    message: `Orca Personal enforces strict two-layer communication: Layer 2 worker cannot message "${target}". Report directly to your Layer 1 Dictator (run:${senderWorker.runId}).`
  }
}

/**
 * Enforces strict two-layer reply rules when a Layer 2 worker replies to plain mail:
 * a Layer 2 worker may only reply to messages sent by its owning Layer 1 Dictator, never peer workers.
 */
export function evaluateTwoLayerReplyPolicy(input: {
  senderWorker: Layer2WorkerContext | null
  originalRunId: string
  originalFromAgent: string
}): TwoLayerPolicyDecision {
  const { senderWorker } = input
  if (!senderWorker || !isActiveLayer2WorkerDepth(senderWorker.depth)) {
    return { allowed: true }
  }

  if (input.originalRunId !== senderWorker.runId) {
    return {
      allowed: false,
      code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      message: `Layer 2 worker cannot reply to messages outside its owning Run (${senderWorker.runId}).`
    }
  }

  const fromNorm = normalizeAddress(input.originalFromAgent)
  if (!fromNorm || fromNorm.startsWith('dispatch:')) {
    return {
      allowed: false,
      code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
      message: `Orca Personal forbids Layer 2 worker-to-worker replies (${input.originalFromAgent}). Communicate only with your Layer 1 Dictator.`
    }
  }

  const allowedCoordinatorSenders = new Set<string>([`run:${senderWorker.runId}`.toLowerCase()])
  for (const addr of senderWorker.owningCoordinatorAddresses) {
    const norm = normalizeAddress(addr)
    if (norm) {
      allowedCoordinatorSenders.add(norm)
    }
  }

  if (allowedCoordinatorSenders.has(fromNorm)) {
    return { allowed: true }
  }

  return {
    allowed: false,
    code: TWO_LAYER_TOPOLOGY_VIOLATION_CODE,
    message: `Orca Personal forbids Layer 2 worker replies to non-dictator sender "${input.originalFromAgent}". Communicate only with your Layer 1 Dictator.`
  }
}
