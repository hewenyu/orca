import { LOCAL_AGENTS, isLocalAgent } from '../../../agent-launch/catalog/local-agents'
import {
  claudeBackgroundArgs,
  claudeTextGenerationToolArgs
} from '../../../text-generation/launch/claude-background-run-isolation'
import {
  CLAUDE_MODEL_LIST_ARGS,
  CLAUDE_MODEL_LIST_STDIN
} from '../../../agent-session/options/model-catalog/claude-model-list-probe'

import { ANTIGRAVITY_EFFORT_FLAGS, ANTIGRAVITY_MODEL_FLAGS } from './antigravity-recipe-options'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import { isTuiAgentEnabled } from '../../../agent-launch/catalog/tui-agent-selection'
import { labelFromModelId } from '../../../agent-session/options/model-catalog/model-id-label'
import type { AiTextActionId } from '../recipes/source-control-ai-actions'
import {
  CLAUDE_THINKING_LEVELS,
  OPENAI_THINKING_LEVELS,
  parseAntigravityModels,
  parseClaudeModels,
  withOpenAiThinking
} from './commit-message-model-parsers'

import type {
  CommitMessageAgentCapability,
  CommitMessageAgentSpec,
  CommitMessageModel
} from './commit-message-agent-contract'

export type {
  ClaudeGenerationArgOptions,
  CommitMessageAgentCapability,
  CommitMessageAgentSpec,
  CommitMessageModel,
  CommitMessageModelCapability,
  TextGenerationFlag,
  ThinkingLevel
} from './commit-message-agent-contract'

// Only local Harnesses can run background actions, including actions loaded from older repositories.
const COMMIT_MESSAGE_AGENT_SPECS: Record<(typeof LOCAL_AGENTS)[number], CommitMessageAgentSpec> = {
  claude: {
    id: 'claude',
    modelFlag: [{ aliases: ['--model'] }],
    effortFlag: [{ aliases: ['--effort'] }],
    label: 'Claude',
    binary: 'claude',
    // Claude -p accepts large prompts on stdin when no positional prompt is supplied.
    promptDelivery: 'stdin',
    buildArgs: ({
      model,
      thinkingLevel,
      strictMcp,
      legacyToolPolicy,
      omitSessionPersistence,
      toolFree,
      userArgs
    }) => [
      '-p',
      ...(omitSessionPersistence ? [] : ['--no-session-persistence']),
      '--output-format',
      'text',
      '--model',
      model,
      ...claudeTextGenerationToolArgs({ strictMcp, legacyToolPolicy, toolFree }),
      ...(thinkingLevel ? ['--effort', thinkingLevel] : []),
      ...claudeBackgroundArgs(strictMcp, userArgs)
    ],
    singletonOptions: [['--model']],
    modelSource: 'dynamic',
    // list_models reads the picker without a listing subcommand; older CLIs exit 0 with control errors, retaining fallback models.
    modelDiscovery: {
      binary: 'claude',
      args: [...CLAUDE_MODEL_LIST_ARGS],
      stdinPayload: CLAUDE_MODEL_LIST_STDIN,
      parse: parseClaudeModels
    },
    models: [
      {
        // Use provider/account aliases; Bedrock/Vertex may reject hardcoded version IDs.
        id: 'haiku',
        label: 'Haiku'
      },
      {
        id: 'sonnet',
        label: 'Sonnet',
        thinkingLevels: CLAUDE_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        id: 'opus',
        label: 'Opus',
        thinkingLevels: CLAUDE_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      }
    ],
    defaultModelId: 'sonnet'
  },
  codex: {
    id: 'codex',
    modelFlag: [
      { aliases: ['--model', '-m'] },
      { aliases: ['-c', '--config'], configKey: 'model' }
    ],
    effortFlag: [{ aliases: ['-c', '--config'], configKey: 'model_reasoning_effort' }],
    label: 'Codex',
    binary: 'codex',
    // codex exec reads stdin without prompt argv, avoiding Windows/SSH/POSIX size limits for staged diffs.
    promptDelivery: 'stdin',
    buildArgs: ({ model, thinkingLevel }) => [
      'exec',
      // Text generation needs no persisted session or workspace writes; use ephemeral read-only mode.
      '--ephemeral',
      '--skip-git-repo-check',
      '-s',
      'read-only',
      '--model',
      model,
      ...(thinkingLevel ? ['-c', `model_reasoning_effort=${thinkingLevel}`] : [])
    ],
    // `-c` is intentionally absent: Codex accepts repeated overrides.
    singletonOptions: [['--model', '-m']],
    modelSource: 'dynamic',
    modelDiscovery: { binary: 'codex', listing: 'codex-app-server' },
    // Match the official picker’s descending version order.
    models: [
      {
        id: 'gpt-5.6-terra',
        label: 'GPT-5.6 Terra',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        id: 'gpt-5.5',
        label: 'GPT-5.5',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        id: 'gpt-5.4',
        label: 'GPT-5.4',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        id: 'gpt-5.4-mini',
        label: 'GPT-5.4 Mini',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        id: 'gpt-5.3-codex',
        label: 'GPT-5.3 Codex',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        // Spark accepts reasoning effort (default medium); unsupported-model refusals concern account tier, not effort.
        id: 'gpt-5.3-codex-spark',
        label: 'GPT-5.3 Codex Spark',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      },
      {
        id: 'gpt-5.2',
        label: 'GPT-5.2',
        thinkingLevels: OPENAI_THINKING_LEVELS,
        defaultThinkingLevel: 'low'
      }
    ],
    defaultModelId: 'gpt-5.6-terra'
  },
  antigravity: {
    id: 'antigravity',
    modelFlag: [{ aliases: ANTIGRAVITY_MODEL_FLAGS }],
    effortFlag: [{ aliases: ANTIGRAVITY_EFFORT_FLAGS }],
    label: 'Antigravity',
    binary: 'agy',
    // Empty --print selects stream input without consuming the next flag (agy >= 1.1.15).
    promptDelivery: 'stdin',
    buildArgs: ({ model, thinkingLevel }) => [
      '--print=',
      '--input-format=stream-json',
      '--output-format=stream-json',
      '--sandbox',
      ...(model && model !== 'default' ? ['--model', model] : []),
      ...(thinkingLevel ? ['--effort', thinkingLevel] : [])
    ],
    singletonOptions: [ANTIGRAVITY_MODEL_FLAGS, ANTIGRAVITY_EFFORT_FLAGS],
    modelSource: 'dynamic',
    modelDiscovery: { binary: 'agy', args: ['models'], parse: parseAntigravityModels },
    models: [{ id: 'default', label: 'Config default' }],
    defaultModelId: 'default'
  }
}

export const DEFAULT_COMMIT_MESSAGE_AGENT_ID: TuiAgent = 'claude'

// Keep custom-command sentinel separate from TuiAgent, whose PTY/workspace flows do not accept user templates.
export const CUSTOM_AGENT_ID = 'custom' as const
export type CustomAgentId = typeof CUSTOM_AGENT_ID
export type CommitMessageAgentChoice = TuiAgent | CustomAgentId
export type DefaultTuiAgentPreference = TuiAgent | 'blank' | null | undefined

export function isCustomAgentId(id: string | null | undefined): id is CustomAgentId {
  return id === CUSTOM_AGENT_ID
}

export function getCommitMessageAgentSpec(agentId: TuiAgent): CommitMessageAgentSpec | undefined {
  return isLocalAgent(agentId) ? COMMIT_MESSAGE_AGENT_SPECS[agentId] : undefined
}

export function resolveCommitMessageAgentChoice(
  configuredAgentId: CommitMessageAgentChoice | null | undefined,
  defaultTuiAgent: DefaultTuiAgentPreference,
  disabledTuiAgents?: Iterable<unknown> | null
): CommitMessageAgentChoice | null {
  if (configuredAgentId) {
    return isLocalAgent(configuredAgentId) || isCustomAgentId(configuredAgentId)
      ? configuredAgentId
      : null
  }
  if (
    defaultTuiAgent &&
    defaultTuiAgent !== 'blank' &&
    isTuiAgentEnabled(defaultTuiAgent, disabledTuiAgents)
  ) {
    return getCommitMessageAgentSpec(defaultTuiAgent) ? defaultTuiAgent : null
  }
  return isTuiAgentEnabled(DEFAULT_COMMIT_MESSAGE_AGENT_ID, disabledTuiAgents)
    ? DEFAULT_COMMIT_MESSAGE_AGENT_ID
    : null
}

export function getCommitMessageModel(
  agentId: TuiAgent,
  modelId: string
): CommitMessageModel | undefined {
  const spec = getCommitMessageAgentSpec(agentId)
  const model = spec?.models.find((m) => m.id === modelId)
  if (model || !spec || spec.modelSource !== 'dynamic' || modelId.trim().length === 0) {
    return model
  }
  return {
    id: modelId,
    label: labelFromModelId(modelId),
    ...withOpenAiThinking(modelId)
  }
}

function toCommitMessageAgentCapability(
  spec: CommitMessageAgentSpec
): CommitMessageAgentCapability {
  return {
    id: spec.id,
    label: spec.label,
    modelSource: spec.modelSource,
    defaultModelId: spec.defaultModelId,
    // Expose copied model capabilities to UI/settings without coupling them to spawn binary/argv or future discovery sources.
    models: spec.models.map((model) => ({
      id: model.id,
      label: model.label,
      ...(model.description ? { description: model.description } : {}),
      ...(model.thinkingLevels ? { thinkingLevels: [...model.thinkingLevels] } : {}),
      ...(model.defaultThinkingLevel ? { defaultThinkingLevel: model.defaultThinkingLevel } : {}),
      ...(model.supportsFastMode ? { supportsFastMode: true } : {})
    }))
  }
}

export function getCommitMessageAgentCapability(
  agentId: TuiAgent
): CommitMessageAgentCapability | undefined {
  const spec = getCommitMessageAgentSpec(agentId)
  return spec ? toCommitMessageAgentCapability(spec) : undefined
}

/** Ordered list of agents that have a non-interactive mode wired up. */
export function listCommitMessageAgentIds(): TuiAgent[] {
  return [...LOCAL_AGENTS]
}

export function listCommitMessageAgentCapabilities(
  _actionId: AiTextActionId
): CommitMessageAgentCapability[] {
  return LOCAL_AGENTS.map((id) => toCommitMessageAgentCapability(COMMIT_MESSAGE_AGENT_SPECS[id]))
}
