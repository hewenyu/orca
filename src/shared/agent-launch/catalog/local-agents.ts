import type { TuiAgent } from './tui-agent'

// Keep the legacy identifiers readable in old sessions. Only these CLIs are offered or launched.
export const LOCAL_AGENTS = [
  'claude',
  'codex',
  'antigravity'
] as const satisfies readonly TuiAgent[]
export type LocalAgent = (typeof LOCAL_AGENTS)[number]

export function isLocalAgent(id: unknown): id is LocalAgent {
  return LOCAL_AGENTS.some((agent) => agent === id)
}
