import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { parseWorkspaceSessionSalvaging } from '../../workspace-session/workspace-session-salvage'
import { WORKSPACE_SESSION_FIELD_OWNERSHIP } from '../../workspace-session/workspace-session-host-field-ownership'
import { redactBrowserMetadata } from '../../browser/browser-metadata-redaction'
import type { WindowViewRecord } from '../../workspace-layout/persistence/window-view-record'
import type { WorkspaceSessionPatch } from '../../workspace-session/workspace-session-state-types'
import { isWorkspaceSessionRecord } from '../../workspace-session/workspace-session-host-records'
import { parseTerminalSurfaceCloseTarget } from '../../workspace-layout/terminal-surfaces/terminal-surface-close-target'

const localHost = lazyZodSchema(() => z.literal('local').optional())
const view = lazyZodSchema(() => {
  const id = z
    .string()
    .min(1)
    .refine((key) => !Object.hasOwn(Object.prototype, key))
  const text = z.string()
  const byId = <T extends z.ZodType>(shape: T) => z.record(id, shape)
  const byWorkspace = <T extends z.ZodType>(shape: T) => byId(byId(shape))
  const browser = z
    .strictObject({
      activePageId: text.nullish(),
      url: text,
      title: text,
      loading: z.boolean(),
      faviconUrl: text.nullable(),
      canGoBack: z.boolean(),
      canGoForward: z.boolean(),
      loadError: z
        .strictObject({ code: z.number(), description: text, validatedUrl: text })
        .nullable(),
      docLocation: z
        .strictObject({ kind: z.literal('workspace-doc'), worktreeId: id, filePath: text })
        .nullish()
    })
    .transform(redactBrowserMetadata)
  return z
    .strictObject({
      workspaces: z.array(id),
      groups: byWorkspace(
        z.strictObject({ activeTabId: id.nullable(), recentTabIds: z.array(id).optional() })
      ).optional(),
      lastFocusedAt: byWorkspace(z.number().nonnegative()).optional(),
      editorDrafts: byWorkspace(
        z.strictObject({
          dirtyDraftContent: text.optional(),
          lastKnownDiskSignature: text.optional()
        })
      ).optional(),
      panes: byId(
        z.strictObject({ activeLeafId: id.nullable(), expandedLeafId: id.nullable() })
      ).optional(),
      scrollback: byId(
        z.strictObject({ buffer: text.optional(), scrollbackRef: text.optional() })
      ).optional(),
      terminalRows: byId(
        z.strictObject({ title: text, generation: z.number().int().nonnegative().optional() })
      ).optional(),
      tabLabels: byWorkspace(text).optional(),
      browserTabs: byWorkspace(browser).optional()
    })
    .optional() satisfies z.ZodType<WindowViewRecord | undefined>
})

const protectedFields = new Set([
  'tabListChangedAtByWorktree',
  'remoteSessionIdsByTabId',
  'desktopRelayOwnerByTabId',
  'desktopRelayAdoptionVersion',
  'terminalTopologyRevisionByRepoId'
])
const writableEntryFields = new Set(
  Object.entries(WORKSPACE_SESSION_FIELD_OWNERSHIP)
    .filter(
      ([field, owner]) =>
        !protectedFields.has(field) &&
        owner !== 'hostPrivate' &&
        owner !== 'global' &&
        owner !== 'worktreeArray'
    )
    .map(([field]) => field)
)
const requiredFields = {
  activeRepoId: null,
  activeWorktreeId: null,
  activeTabId: null,
  tabsByWorktree: {},
  terminalLayoutsByTabId: {}
}

function validKeys(value: unknown): boolean {
  const stack = [value]
  while (stack.length) {
    const item = stack.pop()
    if (item && typeof item === 'object') {
      for (const [key, child] of Object.entries(item)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          return false
        }
        stack.push(child)
      }
    }
  }
  return true
}

const sessionFields = lazyZodSchema(() =>
  z.custom<Record<string, unknown>>(
    (value) =>
      isWorkspaceSessionRecord(value) &&
      validKeys(value) &&
      Object.keys(value).every((field) => Object.hasOwn(WORKSPACE_SESSION_FIELD_OWNERSHIP, field))
  )
)

function validateFields(value: Record<string, unknown>, partial: boolean) {
  const parsed = parseWorkspaceSessionSalvaging(partial ? { ...requiredFields, ...value } : value)
  if (
    !parsed.ok ||
    parsed.droppedCount ||
    (parsed.value.activeWorkspaceExecutionHostId &&
      parsed.value.activeWorkspaceExecutionHostId !== 'local')
  ) {
    return null
  }
  return parsed.value
}

const patch = lazyZodSchema(() =>
  sessionFields.transform((value, ctx): WorkspaceSessionPatch => {
    const parsed = validateFields(value, true)
    if (!parsed || Object.keys(value).some((field) => protectedFields.has(field))) {
      ctx.addIssue({ code: 'custom', message: 'Invalid desktop session patch' })
      return z.NEVER
    }
    return Object.fromEntries(Object.entries(parsed).filter(([key]) => Object.hasOwn(value, key)))
  })
)

export const DesktopSessionGet = lazyZodSchema(() =>
  z.strictObject({
    hostId: localHost,
    workspaceKeys: z.array(z.string().min(1)).optional(),
    deferHydrationConfirm: z.boolean().optional()
  })
)
export const DesktopSessionSet = lazyZodSchema(() =>
  z.strictObject({
    hostId: localHost,
    view,
    state: sessionFields.transform((value, ctx) => {
      const parsed = validateFields(value, false)
      if (!parsed || !Object.keys(requiredFields).every((key) => Object.hasOwn(value, key))) {
        ctx.addIssue({ code: 'custom', message: 'Invalid desktop session' })
        return z.NEVER
      }
      return parsed
    })
  })
)
export const DesktopSessionPatch = lazyZodSchema(() =>
  z.strictObject({ hostId: localHost, view, patch })
)

export const DesktopSessionEntries = lazyZodSchema(() =>
  z
    .strictObject({
      hostId: localHost,
      view,
      fields: patch,
      entries: z.record(
        z.string().refine((field) => writableEntryFields.has(field)),
        z.strictObject({
          set: z.record(z.string(), z.unknown()),
          remove: z.array(z.string().min(1))
        })
      )
    })
    .transform((args, ctx) => {
      const entries: Record<string, { set: Record<string, unknown>; remove: string[] }> = {}
      for (const [field, changes] of Object.entries(args.entries)) {
        const parsed: Record<string, unknown> | null = validateFields(
          { [field]: changes.set },
          true
        )
        const set = parsed?.[field]
        if (
          !isWorkspaceSessionRecord(set) ||
          Object.hasOwn(args.fields, field) ||
          !validKeys(changes.set) ||
          changes.remove.some(
            (key) => Object.hasOwn(changes.set, key) || Object.hasOwn(Object.prototype, key)
          )
        ) {
          ctx.addIssue({ code: 'custom', message: 'Invalid desktop session entries' })
          return z.NEVER
        }
        entries[field] = { set, remove: changes.remove }
      }
      return { ...args, entries }
    })
)

export const DesktopSessionRehydration = lazyZodSchema(() =>
  z.strictObject({
    hostId: localHost,
    workspaceKeys: z.array(z.string().min(1))
  })
)
export const DesktopSessionClose = lazyZodSchema(() =>
  z.strictObject({
    worktreeId: z.string().min(1),
    target: z.unknown().transform((value, ctx) => {
      const parsed = parseTerminalSurfaceCloseTarget(value)
      if (!parsed) {
        ctx.addIssue({ code: 'custom', message: 'Invalid terminal surface' })
        return z.NEVER
      }
      return parsed
    }),
    reason: z.enum(['cleanup', 'user']).default('user')
  })
)
