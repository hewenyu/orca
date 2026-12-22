import { useSyncExternalStore } from 'react'
import type {
  AvatarGenerationApi,
  AvatarGenerationCapability,
  AvatarImageAgent,
  AvatarImageAgentStatus
} from '../../../../shared/avatar-generation/avatar-generation-contract'

/** null until the first check answers. */
let agents: readonly AvatarImageAgentStatus[] | null = null
let checking: Promise<void> | null = null
const listeners = new Set<() => void>()

let fixtureGenerator: AvatarGenerationApi | null = null

export function setFixtureAvatarGenerator(generator: AvatarGenerationApi): void {
  fixtureGenerator = generator
  refreshAvatarCapability()
}

export function avatarGenerationApi(): AvatarGenerationApi | null {
  return fixtureGenerator
}

function sameAgents(
  a: readonly AvatarImageAgentStatus[] | null,
  b: readonly AvatarImageAgentStatus[]
): boolean {
  return (
    a !== null &&
    a.length === b.length &&
    a.every((entry, i) => entry.agent === b[i]?.agent && entry.status === b[i]?.status)
  )
}

function publish(next: readonly AvatarImageAgentStatus[]): void {
  // An unchanged answer (most refreshes) wakes nobody.
  if (sameAgents(agents, next)) {
    return
  }
  agents = next
  for (const listener of listeners) {
    listener()
  }
}

/** Asks main again (its probe is cached briefly); the answer reaches every reader. */
export function refreshAvatarCapability(): void {
  const api = avatarGenerationApi()
  if (!api || checking) {
    return
  }
  checking = api
    .capability()
    .then(
      (found: AvatarGenerationCapability | undefined) => {
        // A bridge without this namespace (web fallbacks) answers undefined: no Generate.
        publish(Array.isArray(found?.agents) ? found.agents : [])
      },
      () => {}
    )
    .finally(() => {
      checking = null
    })
}

/** A run's outcome is fresher than the last check: it proves an agent ready or signed out. */
export function setAvatarAgentStatus(
  agent: AvatarImageAgent,
  status: AvatarImageAgentStatus['status']
): void {
  if (agents?.some((entry) => entry.agent === agent && entry.status !== status)) {
    publish(agents.map((entry) => (entry.agent === agent ? { agent, status } : entry)))
  }
}

export function readAvatarCapability(): readonly AvatarImageAgentStatus[] | null {
  return agents
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAvatarCapability(): readonly AvatarImageAgentStatus[] | null {
  return useSyncExternalStore(subscribe, readAvatarCapability)
}
