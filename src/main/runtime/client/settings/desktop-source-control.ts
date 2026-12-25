import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { DesktopSourceControlPatch } from '../../../../shared/rpc-contract/client-ui/desktop-source-control'
import { normalizeSourceControlAiSettings } from '../../../../shared/source-control/ai/settings/source-control-ai-settings'
import {
  selectSourceControlAiModelChoiceForHost,
  clearSourceControlAiModelChoiceForHost
} from '../../../../shared/source-control/ai/settings/source-control-ai-model-selection'
import {
  setSourceControlActionAgentDefault,
  setSourceControlActionDefault,
  type AiTextActionId
} from '../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY as local } from '../../../../shared/source-control/ai/generation/commit-message-host-key'

type Before = Partial<
  Pick<GlobalSettings, 'sourceControlAi' | 'commitMessageAi' | 'autoRenameBranchFromWork'>
>
export function desktopSourceControl(settings: Before) {
  return {
    autoRenameBranchFromWork: settings.autoRenameBranchFromWork !== false,
    ai: normalizeSourceControlAiSettings(settings.sourceControlAi, settings.commitMessageAi)
  }
}
function textAction(id: string): id is AiTextActionId {
  return ['commitMessage', 'pullRequest', 'branchName', 'conversationName'].includes(id)
}
export function sourceControlPatch(
  before: Before,
  { ai, ...flags }: DesktopSourceControlPatch
): Partial<GlobalSettings> {
  if (!ai) {
    return flags
  }
  const { recipe, prCreationDefaults, ...other } = ai
  const source = desktopSourceControl(before).ai
  const next = { ...source, ...other }
  if (prCreationDefaults) {
    next.prCreationDefaults = { ...source.prCreationDefaults, ...prCreationDefaults }
  }
  if (recipe) {
    const { id, agentId, choice, ...patch } = recipe
    if (agentId !== undefined) {
      next.actions = setSourceControlActionAgentDefault(source.actions, id, agentId)
    }
    next.actions = setSourceControlActionDefault(next.actions, id, patch)
    if (choice && textAction(id)) {
      const existing = source.modelOverridesByOperation?.[id]
      const model = choice.model.trim()
      const selection = model
        ? selectSourceControlAiModelChoiceForHost(existing, local, choice.agentId, model)
        : clearSourceControlAiModelChoiceForHost(existing, local, choice.agentId)
      if (model && selection && choice.effort !== undefined) {
        const levels = { ...selection.selectedThinkingByModel }
        if (choice.effort) {
          levels[model] = choice.effort
        } else {
          delete levels[model]
        }
        selection.selectedThinkingByModel = levels
      }
      next.modelOverridesByOperation = { ...source.modelOverridesByOperation, [id]: selection }
    }
  }
  return { ...flags, sourceControlAi: next }
}
