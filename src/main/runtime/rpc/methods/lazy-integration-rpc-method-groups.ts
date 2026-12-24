import {
  disabledPrefixRpcMethodGroup,
  prefixRpcMethodGroup,
  type LazyRpcMethodGroup
} from '../lazy-rpc-method-group'
import {
  botsDisabledMessage,
  externalTaskIntegrationsDisabledMessage,
  mcpManagementDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  voiceDictationDisabledMessage
} from '../../../../shared/personal/phase1-surface-policy'
import { disableRpcMethods } from './phase1-disabled-rpc-methods'

const inventory = prefixRpcMethodGroup(
  [],
  async () => {
    const sessions = await import('./mcp-stale-sessions')
    return [sessions.MCP_STALE_SESSIONS_METHOD]
  },
  { exactNames: ['mcpServers.sessions.stale'] }
)

export const LAZY_INTEGRATION_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  inventory,
  disabledPrefixRpcMethodGroup(
    ['bots.', 'botShare.', 'sharedBots.', 'webhooks.', 'connector.', 'google.'],
    botsDisabledMessage(),
    { exactNames: ['worktree.releaseBotHome'] }
  ),
  prefixRpcMethodGroup(['mcpServers.'], async () => {
    const { BOT_RPC_METHODS } = await import('./bot-rpc-methods')
    const remaining = BOT_RPC_METHODS.filter((method) => !inventory.matches(method.name))
    return PERSONAL_PHASE1_SURFACES.mcpManagement
      ? remaining
      : disableRpcMethods(remaining, mcpManagementDisabledMessage())
  }),
  prefixRpcMethodGroup(
    ['emulator.'],
    async () => (await import('./emulator/emulator')).EMULATOR_METHODS
  ),
  prefixRpcMethodGroup(['speech.'], async () => {
    const { SPEECH_METHODS } = await import('./speech/speech')
    return PERSONAL_PHASE1_SURFACES.voiceDictation
      ? SPEECH_METHODS
      : disableRpcMethods(SPEECH_METHODS, voiceDictationDisabledMessage())
  }),
  prefixRpcMethodGroup(
    ['gitlab.'],
    async () => (await import('./source-control/gitlab/gitlab')).GITLAB_METHODS
  ),
  prefixRpcMethodGroup(
    ['bitbucket.'],
    async () => (await import('./source-control/bitbucket/bitbucket')).BITBUCKET_METHODS
  ),
  prefixRpcMethodGroup(
    ['hostedReview.'],
    async () => (await import('./source-control/reviews/hosted-review')).HOSTED_REVIEW_METHODS
  ),
  prefixRpcMethodGroup(['linear.'], async () => {
    const [{ LINEAR_METHODS }, { LINEAR_AGENT_ACCESS_METHODS }] = await Promise.all([
      import('./integrations/linear/linear'),
      import('./integrations/linear/linear-agent-access')
    ])
    const methods = [...LINEAR_METHODS, ...LINEAR_AGENT_ACCESS_METHODS]
    return PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
      ? methods
      : disableRpcMethods(methods, externalTaskIntegrationsDisabledMessage())
  }),
  prefixRpcMethodGroup(
    ['jira.'],
    async () => {
      const { JIRA_METHODS } = await import('./integrations/jira/jira')
      return PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
        ? JIRA_METHODS
        : disableRpcMethods(JIRA_METHODS, externalTaskIntegrationsDisabledMessage())
    },
    { streamingNames: ['jira.attachmentImage', 'jira.getIssueStream', 'jira.issueCommentsStream'] }
  ),
  prefixRpcMethodGroup(
    ['computer.'],
    async () => (await import('./computer/computer')).COMPUTER_METHODS
  ),
  prefixRpcMethodGroup(['automation.', 'runtime.automaticWork.'], async () => {
    const [{ AUTOMATION_METHODS }, { AUTOMATIC_WORK_METHODS }] = await Promise.all([
      import('./automations/automations'),
      import('./automations/automatic-work')
    ])
    return [...AUTOMATION_METHODS, ...AUTOMATIC_WORK_METHODS]
  }),
  prefixRpcMethodGroup(
    ['artifacts.'],
    async () => (await import('./artifacts/artifacts')).ARTIFACT_METHODS
  ),
  prefixRpcMethodGroup(['skills.'], async () => (await import('./skills/skills')).SKILL_METHODS),
  prefixRpcMethodGroup(
    ['linkPreview.'],
    async () => (await import('./link-preview/link-preview')).LINK_PREVIEW_METHODS
  ),
  prefixRpcMethodGroup(
    ['diagnostics.'],
    async () => (await import('./host-management/diagnostics')).DIAGNOSTICS_METHODS
  ),
  prefixRpcMethodGroup(
    ['managedServer.'],
    async () => (await import('./host-management/managed-server')).MANAGED_SERVER_METHODS
  )
]
