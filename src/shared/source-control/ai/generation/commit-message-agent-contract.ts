import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type { GenerationArgument } from './generation-argument'

// Keep noninteractive generation separate from tui-agent-config’s interactive PTY launch contract.

export type ThinkingLevel = { id: string; label: string }

export type CommitMessageModel = {
  id: string
  label: string
  /** Discovery-provided detail, e.g. what a CLI alias resolves to on this host. */
  description?: string
  /** Omit when the model does not expose an effort selector — the UI then hides the dropdown. */
  thinkingLevels?: ThinkingLevel[]
  /** Required when thinkingLevels is present. */
  defaultThinkingLevel?: string
  /** Whether the model exposes Claude's mid-session Fast mode toggle. */
  supportsFastMode?: boolean
  /** Whether Claude's listing says the model runs its auto permission mode; absent is unknown. */
  supportsAutoMode?: boolean
  /** CLI default model ID; older remote hosts may omit this discovery field. */
  isDefault?: boolean
  /** Tokens the model's context window holds, where the listing states it. */
  contextWindowTokens?: number
  /** The versioned model an alias row runs; absent from older remote hosts. */
  resolvedModel?: string
}

export type TextGenerationFlag = {
  aliases: readonly string[]
  configKey?: string
  modelVariant?: boolean
}

/** Claude only: the fallback steps runClaudeGenerationAttempts plans with. */
export type ClaudeGenerationArgOptions = {
  strictMcp?: boolean
  /** The tool-policy syntax older CLIs accept. */
  legacyToolPolicy?: boolean
  omitSessionPersistence?: boolean
}

export type CommitMessageAgentSpec = {
  id: TuiAgent
  label: string
  binary: string
  /** Transport for the prompt; stdin and file delivery avoid argv limits. */
  promptDelivery: 'argv' | 'stdin' | 'file'
  buildArgs: <T extends GenerationArgument>(
    params: ClaudeGenerationArgOptions & {
      prompt: T
      model: string
      thinkingLevel?: string
      toolFree?: boolean
      userArgs?: readonly string[]
    }
  ) => (string | T)[]
  /** User recipe args replace generated singleton alias groups; repeats make yargs parse arrays and crash. Default: model flag only. */
  singletonOptions?: readonly (readonly string[])[]
  modelFlag: readonly TextGenerationFlag[]
  effortFlag: readonly TextGenerationFlag[]
  modelSource: 'static' | 'dynamic'
  /** Discover models on main for dynamic sources. */
  modelDiscovery?:
    | {
        binary: string
        args: string[]
        /** Written to the CLI's stdin, for CLIs whose listing is request-driven. */
        stdinPayload?: string
        parse: (stdout: string) => CommitMessageModel[]
      }
    | {
        binary: string
        /** Listed over the CLI's app-server `model/list`; main owns the app-server arguments. */
        listing: 'codex-app-server'
      }
  models: CommitMessageModel[]
  defaultModelId: string
}

export type CommitMessageModelCapability = {
  id: string
  label: string
  description?: string
  thinkingLevels?: ThinkingLevel[]
  defaultThinkingLevel?: string
  supportsFastMode?: boolean
  /** Absent from an older remote host, which simply yields no default to display. */
  isDefault?: boolean
  /** Absent from an older remote host; readers then treat the window as unknown. */
  contextWindowTokens?: number
  /** The versioned model an alias row runs; absent from an older remote host. */
  resolvedModel?: string
}

export type CommitMessageAgentCapability = {
  id: TuiAgent
  label: string
  modelSource: 'static' | 'dynamic'
  models: CommitMessageModelCapability[]
  defaultModelId: string
}
