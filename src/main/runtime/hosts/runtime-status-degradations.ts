import {
  type RuntimeDegradation,
  TERMINAL_PERSISTENCE_DEGRADATION_CAPABILITY,
  TERMINAL_PERSISTENCE_UNAVAILABLE_CODE,
  TERMINAL_PERSISTENCE_UNAVAILABLE_MESSAGE
} from '../../../shared/remote-runtime/protocol/runtime-capability-degradation'
import { runtimeTerminalDegradation } from '../terminal/launch/native-terminal-availability'

const freshLocalPtysPersistentChecks = new WeakMap<object, () => boolean>()

export function setFreshLocalPtysPersistentCheck(
  runtime: object,
  check: (() => boolean) | null
): void {
  if (check) {
    freshLocalPtysPersistentChecks.set(runtime, check)
  } else {
    freshLocalPtysPersistentChecks.delete(runtime)
  }
}

export function buildRuntimeStatusDegradations(
  runtime: object,
  _cause: null,
  fallbackPersistentLocalPtys: () => boolean
): RuntimeDegradation[] | undefined {
  const terminalDegradation = runtimeTerminalDegradation()
  const persistentPtysUnavailable = !(
    freshLocalPtysPersistentChecks.get(runtime) ?? fallbackPersistentLocalPtys
  )()
  if (!terminalDegradation && !persistentPtysUnavailable) {
    return undefined
  }
  const degradations: RuntimeDegradation[] = []
  if (terminalDegradation) {
    degradations.push(terminalDegradation)
  }
  if (persistentPtysUnavailable) {
    degradations.push({
      code: TERMINAL_PERSISTENCE_UNAVAILABLE_CODE,
      capability: TERMINAL_PERSISTENCE_DEGRADATION_CAPABILITY,
      message: TERMINAL_PERSISTENCE_UNAVAILABLE_MESSAGE
    })
  }
  return degradations
}
