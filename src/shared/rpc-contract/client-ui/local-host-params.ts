import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { z } from 'zod'
import { BUILT_IN_EDITOR_COMMANDS } from '../../editor/launch/open-in-applications'

const text = lazyZodSchema(() => z.string().trim().min(1))
export const LocalKeybinding = lazyZodSchema(() =>
  z.object({
    actionId: text,
    bindings: z.array(text).max(32).nullable()
  })
)
export const LocalPermission = lazyZodSchema(() =>
  z.object({ id: z.enum(['full-disk-access', 'local-network']) })
)
export const LocalNetworkTest = lazyZodSchema(() =>
  z.object({ host: text, port: z.number().int().min(1).max(65535) })
)
export const LocalPath = lazyZodSchema(() =>
  z.strictObject({
    path: text,
    ownerHostId: z.literal('local').default('local')
  })
)
export const LocalEditor = lazyZodSchema(() =>
  LocalPath.extend({
    builtInEditorId: z.enum(builtInEditorKeys()).optional(),
    openInApplicationId: text.optional()
  })
)
function builtInEditorKeys() {
  return Object.keys(BUILT_IN_EDITOR_COMMANDS).filter(
    (key): key is keyof typeof BUILT_IN_EDITOR_COMMANDS =>
      Object.hasOwn(BUILT_IN_EDITOR_COMMANDS, key)
  )
}
export const LocalWorktreeLabel = lazyZodSchema(() =>
  z.object({
    targetUrl: text,
    projectName: text,
    worktreeName: text,
    repoId: text.nullish(),
    worktreeId: text.nullish()
  })
)
