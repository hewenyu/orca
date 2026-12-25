import { LOCAL_COMMIT_MESSAGE_HOST_KEY as local } from '../../../../src/shared/source-control/ai/generation/commit-message-host-key'
import type { RepoSourceControlAiOverrides as Overrides } from '../../../../src/shared/source-control/ai/settings/source-control-ai-settings-types'
import { normalizeRepoSourceControlAiOverrides } from '../../../../src/shared/source-control/ai/settings/source-control-ai-repo-settings'
import {
  selectSourceControlAiModelChoiceForHost,
  clearSourceControlAiModelChoiceForHost
} from '../../../../src/shared/source-control/ai/settings/source-control-ai-model-selection'
import type { RecipePatch, ActionId } from '../source/control'
import type { ProjectState } from './state'

export function applyOverrides(s: ProjectState, patch: Overrides) {
  const next = normalizeRepoSourceControlAiOverrides({ ...s.repo().sourceControlAi, ...patch })
  return s.changeRepo({ sourceControlAi: next ?? null })
}
export function operation(id: ActionId) {
  return id === 'branchName' || id === 'commitMessage' || id === 'pullRequest' ? id : undefined
}
export function projectRecipe(
  s: ProjectState,
  { id, choice, ...patch }: RecipePatch,
  inherit = false
) {
  if (id === 'conversationName') {
    throw new Error('Invalid project action')
  }
  const ai = s.repo().sourceControlAi
  const modelOverridesByOperation = { ...ai?.modelOverridesByOperation }
  const actionOverrides = { ...ai?.actionOverrides }
  const instructionsByOperation = { ...ai?.instructionsByOperation }
  const op = operation(id)
  if (inherit) {
    delete actionOverrides[id]
    if (op) {
      delete modelOverridesByOperation[op]
      delete instructionsByOperation[op]
    }
  } else if (op && choice) {
    const stored = modelOverridesByOperation[op]
    const model = choice.model.trim()
    const next = model
      ? selectSourceControlAiModelChoiceForHost(stored, local, choice.agentId, model)
      : clearSourceControlAiModelChoiceForHost(stored, local, choice.agentId)
    if (model && next && choice.effort !== undefined) {
      const levels = { ...next.selectedThinkingByModel }
      if (choice.effort) {
        levels[model] = choice.effort
      } else {
        delete levels[model]
      }
      next.selectedThinkingByModel = levels
    }
    modelOverridesByOperation[op] = next
  } else {
    actionOverrides[id] = { ...actionOverrides[id], ...patch }
  }
  return applyOverrides(s, { actionOverrides, modelOverridesByOperation, instructionsByOperation })
}
