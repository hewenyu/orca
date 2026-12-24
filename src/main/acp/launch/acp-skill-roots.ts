// ACP has no standard skill delivery; use each agent's per-process configuration.

import type { NativeChatSkillRoot } from '../../native-chat/native-chat-skill-roots'

export type AcpSkillRootsInput = {
  roots: readonly NativeChatSkillRoot[]
  version: string | null
  env: Readonly<Record<string, string>>
}

export type AcpSkillRootsLaunch = {
  /** The roots the agent loads; the rest reach it only through its instructions. */
  loaded: readonly NativeChatSkillRoot[]
  pluginDirs: readonly string[]
  /** After the agent's own arguments. */
  args?: readonly string[]
  env?: Record<string, string>
}

/** Null: the agent loads none of the roots. */
export type AcpSkillRootsLoader = (input: AcpSkillRootsInput) => Promise<AcpSkillRootsLaunch | null>
