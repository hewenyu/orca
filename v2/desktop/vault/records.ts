import {
  AI_VAULT_SCOPE_PATHS_MAX_COUNT,
  type AiVaultSession,
  type AiVaultScope
} from '../../../src/shared/ai-vault/contracts/ai-vault-types'
import { deriveAiVaultScopeSessionPaths } from '../../../src/shared/ai-vault/scanning/ai-vault-scope-paths'
import {
  aiVaultSessionInScope,
  createAiVaultScopeCwdMatcher
} from '../../../src/shared/ai-vault/scanning/ai-vault-scope-cwd-match'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import { record, records } from '../shell/records'
import type { Desktop } from '../shell/desktop'
import type { Agent } from '../workspaces/agents'

export type Session = AiVaultSession & { agent: Agent }
export type Scope = AiVaultScope
export type Row = {
  key: string
  agent: Agent
  sessionId: string
  title: string
  cwd: string | null
  branch: string | null
  time: number
  messages: number
  excerpt: string
  evidence?: string
  lookupPath?: string
  session?: Session
  structured?: Session['structuredSession']
}
function nullableText(v: unknown) {
  return typeof v === 'string' || v === null
}
function isSession(value: unknown): value is Session {
  return (
    record(value) &&
    value.executionHostId === 'local' &&
    isSupportedPersonalTuiAgent(value.agent) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.filePath === 'string' &&
    typeof value.sessionId === 'string' &&
    nullableText(value.codexHome) &&
    nullableText(value.cwd) &&
    nullableText(value.branch) &&
    typeof value.messageCount === 'number' &&
    typeof value.modifiedAt === 'string' &&
    Array.isArray(value.previewMessages) &&
    value.previewMessages.every(
      (v) => record(v) && typeof v.text === 'string' && typeof v.role === 'string'
    )
  )
}
export function sessions(value: unknown, paths: string[]) {
  const matcher = createAiVaultScopeCwdMatcher(paths)
  return records(value)
    .filter(isSession)
    .filter((item) => !paths.length || aiVaultSessionInScope(matcher, item))
}
export function scopePaths(app: Desktop, scope: Scope) {
  if (scope === 'all') {
    return []
  }
  const trees = app.catalog.worktrees().filter((w) => !w.hostId || w.hostId === 'local')
  const active = app.catalog.active()
  return deriveAiVaultScopeSessionPaths(active ?? null, trees, { scope }).slice(
    0,
    AI_VAULT_SCOPE_PATHS_MAX_COUNT
  )
}
export function historyRow(item: Session): Row {
  const preview = item.previewMessages
  return {
    key: item.id,
    agent: item.agent,
    sessionId: item.sessionId,
    title: item.title || 'Untitled session',
    cwd: item.cwd,
    branch: item.branch,
    time: Date.parse(item.updatedAt || item.modifiedAt) || 0,
    messages: item.messageCount,
    excerpt: item.lastUserPrompt || preview.at(-1)?.text || '',
    session: item,
    structured: item.structuredSession
  }
}
export function results(value: unknown, history: Session[], paths: string[]) {
  if (
    !record(value) ||
    value.kind !== 'results' ||
    !Array.isArray(value.hits) ||
    !record(value.page)
  ) {
    if (record(value) && value.kind === 'stale-cursor') {
      throw new Error('Search results changed. Refresh to start again.')
    }
    throw new Error('Full-text search unavailable. Check the local index and refresh.')
  }
  const matcher = createAiVaultScopeCwdMatcher(paths)
  const matches: Row[] = []
  for (const hit of records(value.hits)) {
    if (
      !isSupportedPersonalTuiAgent(hit.agent) ||
      (hit.executionHostId !== undefined && hit.executionHostId !== 'local') ||
      !record(hit.source) ||
      typeof hit.title !== 'string' ||
      typeof hit.sessionId !== 'string' ||
      !nullableText(hit.cwd) ||
      !nullableText(hit.branch)
    ) {
      continue
    }
    const source = hit.source
    const item =
      source.presence === 'present'
        ? history.find(
            (row) =>
              row.agent === hit.agent &&
              row.sessionId === hit.sessionId &&
              row.filePath === source.filePath
          )
        : undefined
    if (
      paths.length &&
      !item &&
      !matcher(hit.cwd, typeof source.filePath === 'string' ? source.filePath : undefined)
    ) {
      continue
    }
    const evidence =
      record(hit.evidence) && typeof hit.evidence.snippet === 'string'
        ? hit.evidence.snippet
        : undefined
    const chat = hit.structuredSession
    const structured =
      record(chat) && typeof chat.sessionId === 'string' && typeof chat.workspaceId === 'string'
        ? { sessionId: chat.sessionId, workspaceId: chat.workspaceId }
        : item?.structuredSession
    matches.push({
      key: item?.id ?? JSON.stringify([hit.agent, hit.sessionId, source.filePath]),
      agent: hit.agent,
      sessionId: hit.sessionId,
      title: hit.title || item?.title || 'Untitled session',
      branch: hit.branch,
      cwd: hit.cwd,
      session: item,
      lookupPath:
        !item && source.presence === 'present' && typeof source.filePath === 'string'
          ? source.filePath
          : undefined,
      structured,
      time: typeof hit.updatedAt === 'string' ? Date.parse(hit.updatedAt) || 0 : 0,
      messages: Number(hit.messageCount) || 0,
      excerpt: (evidence ?? item?.lastUserPrompt ?? '').replace(/\[\[(.*?)\]\]/g, '$1'),
      evidence
    })
  }
  const page = value.page
  return { matches, cursor: page.hasMore && typeof page.cursor === 'string' ? page.cursor : '' }
}
export function listArgs(scope: Scope, paths: string[], limit: number) {
  if (scope !== 'all' && !paths.length) {
    throw new Error('Select a workspace to see its sessions.')
  }
  return { limit, ...(scope === 'all' ? {} : { scopePaths: paths, scopeOnly: true }) }
}
export async function titles(app: Desktop, items: Session[], signal: AbortSignal) {
  const requests = items
    .slice(0, 64)
    .map(({ agent, sessionId, filePath }) => ({ agent, sessionId, transcriptPath: filePath }))
  if (!requests.length) {
    return items
  }
  const reply = await app.client.call('aiVault.resolveSessionTitles', { requests }, 30000, signal)
  if (!record(reply)) {
    return items
  }
  const known = records(reply.titles)
  return items.map((item) => {
    const named = known.find(
      (t) => t.agent === item.agent && t.sessionId === item.sessionId && t.kind === 'named'
    )
    return typeof named?.title === 'string' ? { ...item, title: named.title } : item
  })
}

export async function readMatch(client: Desktop['client'], row: Row, signal?: AbortSignal) {
  if (!row.lookupPath) {
    throw new Error('This transcript is no longer on disk.')
  }
  const reply = await client.call(
    'aiVault.listSessions',
    { unlimited: true, ...(row.cwd ? { scopeOnly: true, scopePaths: [row.cwd] } : {}) },
    150000,
    signal
  )
  const session = record(reply)
    ? sessions(reply.sessions, []).find(
        (s) =>
          s.agent === row.agent &&
          s.sessionId === row.sessionId &&
          s.filePath === row.lookupPath &&
          (!row.cwd || s.cwd === row.cwd || s.cwdAliases?.includes(row.cwd))
      )
    : undefined
  if (
    !session ||
    (row.structured && session.structuredSession?.sessionId !== row.structured.sessionId)
  ) {
    throw new Error('The indexed session changed. Refresh search results.')
  }
  return session
}
