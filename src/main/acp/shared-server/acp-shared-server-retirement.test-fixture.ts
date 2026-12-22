import type { AcpSharedServerRetireScope } from '../launch/acp-launch-contract'

// Exercise pooled process retirement without a credential store or a login watcher.
type Observer = (scope: AcpSharedServerRetireScope) => void
const listeners = new Set<Observer>()
let revision = 0

export const serverRevision = () => revision

export function retireServers(scope: AcpSharedServerRetireScope = 'all') {
  if (scope === 'direct') {
    revision++
  }
  for (const listener of listeners) {
    listener(scope)
  }
}

export function onRetire(listener: Observer) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetRetirement() {
  revision = 0
  listeners.clear()
}
