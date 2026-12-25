import { tr } from '../i18n/language'
import { isQuickOpenRemoteQueryTooLarge } from '../../../src/shared/quick-open/quick-open-query-size'
import { parseQuickOpenQueryTarget } from '../../../src/shared/quick-open/quick-open-query-target'
import { openFile } from '../panes/files'
import { record, records } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'
import type { Agent } from './agents'
import type { Glyph } from '../ui/controls'

export type Choice = {
  title: string
  description?: string
  agent?: Agent
  binding?: string
  path?: string
  icon: Glyph
  select: () => void
}

function symbolChoices(app: Desktop, source: unknown, name: string) {
  const choices: Choice[] = []
  const keyword =
    /\b(?:function|class|interface|type|enum|const|let|var|def|func|fn|struct|trait|impl|mod|module|namespace|record|typedef)\s+([a-zA-Z_$][\w$]*)/g
  const method = /(?:^|\s)([a-zA-Z_$][\w$]*)\s*\([^()\n]{0,160}\)\s*\{/g
  for (const file of records(record(source) ? source.files : undefined)) {
    const path = file.relativePath
    if (typeof path !== 'string') {
      continue
    }
    for (const hit of records(file.matches)) {
      const line = hit.line
      const text = hit.lineContent
      if (typeof line !== 'number' || typeof text !== 'string') {
        continue
      }
      const names = new Set<string>()
      for (const match of [...text.matchAll(keyword), ...text.matchAll(method)]) {
        const symbol = match[1]
        if (names.has(symbol) || !symbol.toLowerCase().includes(name.toLowerCase())) {
          continue
        }
        names.add(symbol)
        const column = (match.index ?? 0) + match[0].indexOf(symbol) + 1
        choices.push({
          title: symbol,
          description: `${path}:${line}`,
          icon: 'Braces',
          select: () => app.run(openFile(app, path, line, column))
        })
      }
    }
  }
  return choices.sort((a, b) => Number(b.title === name) - Number(a.title === name)).slice(0, 30)
}

export async function quickOpen(
  app: Desktop,
  id: string,
  input: string,
  signal: AbortSignal
): Promise<Choice[]> {
  if (isQuickOpenRemoteQueryTooLarge(input)) {
    throw new Error(tr('The file search is too long. Shorten your query.'))
  }
  const worktree = `id:${id}`
  if (input.startsWith('#')) {
    const query = input.slice(1).trim()
    if (query.length < 2) {
      return []
    }
    const source = await app.client.call(
      'files.search',
      { worktree, query, maxResults: 160 },
      30000,
      signal
    )
    return symbolChoices(app, source, query)
  }
  const { pathQuery: query, line, column } = parseQuickOpenQueryTarget(input)
  const paths = await matchingPaths(app, id, query, signal)
  return paths.map((path) => {
    const parts = path.split('/')
    return {
      path,
      title: parts.pop() || path,
      description: parts.join('/'),
      icon: path.endsWith('.md') ? 'FileText' : 'FileCode',
      select: () => app.run(openFile(app, path, line, column))
    }
  })
}

export async function matchingPaths(app: Desktop, id: string, query: string, signal: AbortSignal) {
  const worktree = `id:${id}`
  const result = query
    ? await app.client.call(
        'files.searchPaths',
        { worktree, query, mode: 'quick-open', limit: 30 },
        30000,
        signal
      )
    : await app.client.call('files.listAll', { worktree, maxResults: 30 }, 30000, signal)
  const paths = Array.isArray(result)
    ? result
    : records(record(result) ? result.files : undefined).map((f) => f.relativePath)
  return paths.filter((path): path is string => typeof path === 'string')
}
