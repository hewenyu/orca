import type { Options as ClaudeAgentSdkOptions } from '@anthropic-ai/claude-agent-sdk'
import { claudeLaunchServers } from '../../../bots/bot-tools-claude'
import type { SessionMcpTools } from '../../../mcp-servers/session-mcp-tools'
import type { ReadOnlySessionMode } from '../../../bots/bot-look-around-policy'
import {
  linkedSkillsSection,
  type LinkedSkillProject
} from '../../../native-chat/native-chat-skill-roots'
import {
  type ClaudeReadOnlyOptions,
  claudeReadOnlyOptions
} from '../../claude-structured-read-only-options'
import type { ClaudeLaunchFlags } from './claude-structured-launch-flags'

/** What a chat adds over the base launch: its instructions, a read-only session's limits, and a
 *  bot's own tools on top of the owner's (a read-only session gets none, nor one whose managed
 *  settings refused them). */
export async function claudeBotSessionOptions(
  basis: {
    instructions(linkedSkills?: string | null): Promise<string | null>
    readOnly?: ReadOnlySessionMode | null
  },
  linked: readonly LinkedSkillProject[],
  tools: SessionMcpTools,
  { refused, mcpServersDelivery }: Pick<ClaudeLaunchFlags, 'refused' | 'mcpServersDelivery'>
): Promise<
  Pick<ClaudeAgentSdkOptions, 'systemPrompt' | 'mcpServers' | 'mcpServersDelivery'> &
    ClaudeReadOnlyOptions
> {
  const own = await basis.instructions(linkedSkillsSection(linked, []))
  const toolsOff = tools.servers.length > 0 && refused.mcpConfig
  const instructions = own
  return {
    ...(instructions
      ? { systemPrompt: { type: 'preset', preset: 'claude_code', append: instructions } }
      : {}),
    ...(basis.readOnly ? claudeReadOnlyOptions(basis.readOnly) : {}),
    ...(tools.servers.length > 0 && !toolsOff
      ? { mcpServers: claudeLaunchServers(tools), mcpServersDelivery }
      : {})
  }
}
