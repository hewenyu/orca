import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { PERSONAL_SUPPORTED_TUI_AGENTS } from '../../personal/phase1-surface-policy'

export const DesktopSourceControlUpdate = lazyZodSchema(() =>
  z.strictObject({
    sourceControlGroupOrder: z.enum(['changes-first', 'staged-first']).optional(),
    sourceControlCompareAgainstUpstream: z.boolean().optional(),
    autoRenameBranchFromWork: z.boolean().optional(),
    ai: z
      .strictObject({
        enabled: z.boolean().optional(),
        customAgentCommand: z.string().max(8192).optional(),
        prCreationDefaults: z
          .strictObject({
            draft: z.boolean().optional(),
            useTemplate: z.boolean().optional(),
            generateDetailsOnOpen: z.boolean().optional(),
            openAfterCreate: z.boolean().optional()
          })
          .optional(),
        recipe: z
          .strictObject({
            id: z.enum([
              'commitMessage',
              'pullRequest',
              'branchName',
              'conversationName',
              'fixCommitFailure',
              'fixPushFailure',
              'fixChecks',
              'resolveConflicts',
              'resolveComments'
            ]),
            agentId: z
              .enum([...PERSONAL_SUPPORTED_TUI_AGENTS, 'custom'])
              .nullable()
              .optional(),
            agentArgs: z.string().max(8192).optional(),
            commandInputTemplate: z.string().max(32000).optional(),
            choice: z
              .strictObject({
                agentId: z.enum(PERSONAL_SUPPORTED_TUI_AGENTS),
                model: z.string().max(512),
                effort: z.string().max(128).optional()
              })
              .optional()
          })
          .optional()
      })
      .optional()
  })
)
export type DesktopSourceControlPatch = z.infer<typeof DesktopSourceControlUpdate>
