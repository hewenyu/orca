import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../lazy-rpc-method-group'
import { loadBotSubsystems } from '../../construction/bot-subsystems-slot'
import { loadOrchestrationDbClass } from '../../orchestration/db/orchestration-db-class'
import {
  botsDisabledMessage,
  externalTaskIntegrationsDisabledMessage,
  mcpManagementDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  voiceDictationDisabledMessage
} from '../../../../shared/personal/phase1-surface-policy'
import { disableRpcMethods } from './phase1-disabled-rpc-methods'

// The sidebar reads these inventories before any bot, connector or webhook is used.
const inventory = prefixRpcMethodGroup(
  ['bots.groups.', 'bots.access.'],
  async () => {
    const [bots, groups, access, sessions] = await Promise.all([
      import('./bots-list'),
      import('./bot-groups'),
      import('./bots-access'),
      import('./mcp-stale-sessions')
    ])
    const botMethods = [
      bots.BOT_LIST_METHOD,
      ...groups.BOT_GROUP_METHODS,
      ...access.BOT_ACCESS_METHODS
    ]
    return [
      ...(PERSONAL_PHASE1_SURFACES.bots
        ? botMethods
        : disableRpcMethods(botMethods, botsDisabledMessage())),
      sessions.MCP_STALE_SESSIONS_METHOD
    ]
  },
  { exactNames: ['bots.list', 'mcpServers.sessions.stale'] }
)

export const LAZY_INTEGRATION_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  inventory,
  prefixRpcMethodGroup(
    ['bots.', 'botShare.', 'sharedBots.', 'mcpServers.', 'webhooks.'],
    async () => {
      if (!PERSONAL_PHASE1_SURFACES.bots) {
        const { BOT_RPC_METHODS } = await import('./bot-rpc-methods')
        const remaining = BOT_RPC_METHODS.filter((method) => !inventory.matches(method.name))
        const mcpMethods = remaining.filter((method) => method.name.startsWith('mcpServers.'))
        const botMethods = remaining.filter((method) => !method.name.startsWith('mcpServers.'))
        return [
          ...disableRpcMethods(botMethods, botsDisabledMessage()),
          ...(PERSONAL_PHASE1_SURFACES.mcpManagement
            ? mcpMethods
            : disableRpcMethods(mcpMethods, mcpManagementDisabledMessage()))
        ]
      }
      // Bot writes may create the orchestration DB synchronously; connector hosts install with bot subsystems.
      const [{ BOT_RPC_METHODS }] = await Promise.all([
        import('./bot-rpc-methods'),
        loadBotSubsystems(),
        loadOrchestrationDbClass()
      ])
      return BOT_RPC_METHODS.filter((method) => !inventory.matches(method.name))
    },
    { exactNames: ['worktree.releaseBotHome'] }
  ),
  prefixRpcMethodGroup(['connector.'], async () => {
    if (!PERSONAL_PHASE1_SURFACES.bots) {
      const [{ CONNECTOR_METHODS }, { CONNECTOR_SLACK_MIRROR_METHODS }] = await Promise.all([
        import('./connectors/connector'),
        import('./connectors/connector-slack-mirror')
      ])
      return disableRpcMethods(
        [...CONNECTOR_METHODS, ...CONNECTOR_SLACK_MIRROR_METHODS],
        botsDisabledMessage()
      )
    }
    const [{ CONNECTOR_METHODS }, { CONNECTOR_SLACK_MIRROR_METHODS }] = await Promise.all([
      import('./connectors/connector'),
      import('./connectors/connector-slack-mirror'),
      loadBotSubsystems(),
      loadOrchestrationDbClass()
    ])
    return [...CONNECTOR_METHODS, ...CONNECTOR_SLACK_MIRROR_METHODS]
  }),
  prefixRpcMethodGroup(['google.'], async () => {
    const [
      { GOOGLE_METHODS },
      { GOOGLE_READ_METHODS },
      { GOOGLE_FILES_METHODS },
      { GOOGLE_WRITE_METHODS }
    ] = await Promise.all([
      import('./google'),
      import('./google-read'),
      import('./google-files'),
      import('./google-write')
    ])
    const methods = [
      ...GOOGLE_METHODS,
      ...GOOGLE_READ_METHODS,
      ...GOOGLE_FILES_METHODS,
      ...GOOGLE_WRITE_METHODS
    ]
    return PERSONAL_PHASE1_SURFACES.bots
      ? methods
      : disableRpcMethods(methods, botsDisabledMessage())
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
