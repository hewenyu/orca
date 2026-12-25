import { z } from 'zod'
import {
  renderSourceControlActionCommandTemplate,
  type SourceControlLaunchActionId
} from '../../../../src/shared/source-control/ai/recipes/source-control-ai-actions'
import type { DesktopSourceControlPatch } from '../../../../src/shared/rpc-contract/client-ui/desktop-source-control'
import { isSupportedPersonalTuiAgent } from '../../../../src/shared/personal/phase1-surface-policy'
import { tr } from '../../i18n/language'
import { draftMenu, openChat } from '../../chat/open'
import { agentNames } from '../../workspaces/agents'
import { defaultAgent } from '../agents'
import type { Desktop } from '../../shell/desktop'
import { record } from '../../shell/records'

export type RecipePatch = NonNullable<NonNullable<DesktopSourceControlPatch['ai']>['recipe']>
export type ActionId = RecipePatch['id']
export const recipeTitles: Record<ActionId, [string, string]> = {
  commitMessage: ['Commit message', 'Generate the commit message from staged changes.'],
  pullRequest: ['Pull request details', 'Generate the hosted review title and description.'],
  branchName: ['Branch name', 'Name the generated branch from the first prompt.'],
  conversationName: ['Chat name', 'Generate a short name from the first message.'],
  fixCommitFailure: [
    'Commit failure fixes',
    'Start an agent when a pre-commit hook or git commit fails.'
  ],
  fixPushFailure: ['Push failure fixes', 'Start an agent when a pre-push hook or git push fails.'],
  fixChecks: ['Broken checks fixes', 'Start an agent from failed hosted-review checks.'],
  resolveConflicts: [
    'Conflict resolution',
    'Start an agent for local or hosted-review merge conflicts.'
  ],
  resolveComments: [
    'Review comment resolution',
    'Start an agent from selected unresolved PR or MR comments.'
  ]
}
export const actionIds = Object.keys(recipeTitles).filter((id): id is ActionId =>
  Object.hasOwn(recipeTitles, id)
)
export const reviewDefaults = {
  draft: ['Draft by default', 'Create hosted reviews as drafts unless changed in the composer.'],
  useTemplate: [
    'Use review template when available',
    'Prefer repository pull request templates when no description is set.'
  ],
  generateDetailsOnOpen: [
    'Generate details when opening Create PR',
    'Run hosted-review detail generation once when the composer opens.'
  ],
  openAfterCreate: [
    'Open hosted review after creation',
    'Open the created hosted review in your browser after submit.'
  ]
}
export type ReviewFlag = keyof typeof reviewDefaults
export const reviewFlags = Object.keys(reviewDefaults).filter((id): id is ReviewFlag =>
  Object.hasOwn(reviewDefaults, id)
)
const prefs = z.object({
  autoRenameBranchFromWork: z.boolean(),
  ai: z.object({
    enabled: z.boolean(),
    agentId: z.string().nullable(),
    customAgentCommand: z.string(),
    actions: z
      .record(
        z.string(),
        z.object({
          agentId: z.string().nullish(),
          commandInputTemplate: z.string().optional(),
          agentArgs: z.string().optional()
        })
      )
      .optional(),
    prCreationDefaults: z.record(z.string(), z.boolean()).optional(),
    modelOverridesByOperation: z
      .record(
        z.string(),
        z
          .object({
            selectedModelByAgent: z.record(z.string(), z.string()).optional(),
            selectedThinkingByModel: z.record(z.string(), z.string()).optional()
          })
          .optional()
      )
      .optional()
  })
})
export function settings(app: Desktop) {
  const parsed = prefs.safeParse(app.settings.value('desktopSourceControl'))
  return parsed.success ? parsed.data : undefined
}
export function save(app: Desktop, patch: DesktopSourceControlPatch) {
  return app.settings.save({ desktopSourceControl: patch })
}
export function recipe(app: Desktop, patch: RecipePatch) {
  return save(app, { ai: { recipe: patch } })
}
export function override(app: Desktop) {
  const project = app.catalog.project()
  return project && 'sourceControlAi' in project && record(project.sourceControlAi)
    ? project.sourceControlAi
    : undefined
}
export function enabled(app: Desktop) {
  const local = override(app)?.enabled
  return typeof local === 'boolean' ? local : settings(app)?.ai.enabled !== false
}
export function reviewFlag(app: Desktop, name: ReviewFlag) {
  const local = override(app)?.prCreationDefaults
  return record(local) && typeof local[name] === 'boolean'
    ? local[name]
    : settings(app)?.ai.prCreationDefaults?.[name] === true
}
export function actionMenu(app: Desktop, id: SourceControlLaunchActionId, basePrompt: string) {
  const global = settings(app)?.ai.actions?.[id]
  const project = override(app)?.actionOverrides
  const local = record(project) ? project[id] : undefined
  const template =
    record(local) && typeof local.commandInputTemplate === 'string'
      ? local.commandInputTemplate
      : global?.commandInputTemplate
  const text = renderSourceControlActionCommandTemplate(template || '{basePrompt}', { basePrompt })
  const agent = record(local) && 'agentId' in local ? local.agentId : global?.agentId
  const chosen = isSupportedPersonalTuiAgent(agent) ? agent : defaultAgent(app)
  const menu = draftMenu(app, text)
  if (chosen) {
    menu.unshift(
      {
        label: `${tr(recipeTitles[id][0])} · ${agentNames[chosen]}`,
        onSelect: () => app.run(openChat(app, chosen, text))
      },
      { type: 'separator' }
    )
  }
  return menu
}
