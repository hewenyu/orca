import { notShared, defineMethod } from '../../core'
import { defineLayoutWriteMethod } from '../../layout-write-method'
import {
  claudeAgentTeamsDisabledMessage,
  PERSONAL_PHASE1_SURFACES
} from '../../../../../shared/personal/phase1-surface-policy'
import { disableRpcMethods } from '../phase1-disabled-rpc-methods'
import * as tp from '../../../../../shared/rpc-contract/terminal/terminal-unary-params'

const RAW_AGENT_TEAMS_METHODS = [
  defineLayoutWriteMethod({
    name: 'agentTeams.tmuxCompat',
    ...notShared('workspace'),
    params: tp.AgentTeamsTmuxCompat,
    handler: async (params, { runtime, signal }) => ({
      tmux: await runtime.handleAgentTeamsTmuxCompat(params, signal)
    })
  }),
  defineMethod({
    name: 'agentTeams.prepareLaunch',
    ...notShared('workspace'),
    params: tp.AgentTeamsPrepareLaunch,
    handler: async ({ paneKey, env, prepareAuth }, { runtime }) => ({
      launch: await runtime.prepareClaudeAgentTeamsLeader({ paneKey, baseEnv: env, prepareAuth })
    })
  })
]

export const AGENT_TEAMS_METHODS = PERSONAL_PHASE1_SURFACES.claudeAgentTeams
  ? RAW_AGENT_TEAMS_METHODS
  : disableRpcMethods(RAW_AGENT_TEAMS_METHODS, claudeAgentTeamsDisabledMessage())
