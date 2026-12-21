import { isLocalAgent } from '../../../../shared/agent-launch/catalog/local-agents'
import type { RpcAnyMethodDeclaration } from '../core'
import { DEFAULT_RPC_DISPATCH_CONFIG } from './eager-rpc-method-registry'
import type { LazyRpcMethodGroup } from '../lazy-rpc-method-group'
import { localDesktopMethodAvailable } from '../../local-desktop-surface'

function localDesktopMethod(method: { name: string }): boolean {
  return localDesktopMethodAvailable(method.name)
}

const agentFields = new Set([
  'agent',
  'launchAgent',
  'startupAgent',
  'createdWithAgent',
  'tuiAgent',
  'defaultTuiAgent'
])

const nestedLaunchFields = new Set([
  'target',
  'create',
  'patch',
  'updates',
  'setupEdit',
  'initialAgentStatus',
  'draftPaste',
  'mutation'
])

function localAgentRequest(value: unknown, method: string): boolean {
  if (!value || typeof value !== 'object') {
    return true
  }
  const automation = method === 'automation.create' || method === 'automation.update'
  for (const [field, id] of Object.entries(value)) {
    if (agentFields.has(field) || (automation && field === 'agentId')) {
      const special =
        (automation && id === 'bot') || (method === 'settings.mutateAgentLaunch' && id === 'blank')
      if (typeof id === 'string' && !special && !isLocalAgent(id)) {
        return false
      }
    }
    if (nestedLaunchFields.has(field) && !localAgentRequest(id, method)) {
      return false
    }
    if (
      (field === 'agents' || field === 'providers') &&
      Array.isArray(id) &&
      !id.every(isLocalAgent)
    ) {
      return false
    }
  }
  return true
}

const launchMethods = new Set([
  'agent.launch',
  'agentSession.create',
  'agentSession.createSupport',
  'agentSession.modelCatalog',
  'agentSession.setTargetSelection',
  'preflight.agentModels',
  'settings.mutateAgentLaunch',
  'skills.install',
  'skills.installBundle',
  'skills.previewInstall',
  'terminal.createAgentSession',
  'terminal.ensureAgentSession',
  'worktree.create',
  'terminal.create',
  'terminal.split',
  'automation.create',
  'automation.update',
  'bots.create',
  'bots.update'
])

function localLaunch(method: RpcAnyMethodDeclaration): RpcAnyMethodDeclaration {
  if (
    !method.params ||
    (!launchMethods.has(method.name) && !method.name.startsWith('agentCliUpdate.'))
  ) {
    return method
  }
  return {
    ...method,
    params: method.params.refine(
      (request) => localAgentRequest(request, method.name),
      'Choose Claude Code, Codex or Antigravity.'
    )
  }
}

// Some groups share a loader, e.g. terminal.* and agentTeams.*. Filter the loaded table too.
function localDesktopGroup(group: LazyRpcMethodGroup): LazyRpcMethodGroup {
  return {
    matches: (name) => localDesktopMethodAvailable(name) && group.matches(name),
    streamingNames: group.streamingNames?.filter(localDesktopMethodAvailable),
    load: async () => (await group.load()).filter(localDesktopMethod).map(localLaunch)
  }
}

export const LOCAL_DESKTOP_RPC_CONFIG = {
  methods: DEFAULT_RPC_DISPATCH_CONFIG.methods.filter(localDesktopMethod).map(localLaunch),
  lazyGroups: DEFAULT_RPC_DISPATCH_CONFIG.lazyGroups.map(localDesktopGroup)
}
