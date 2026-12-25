import { record, records } from '../shell/records'
export type Entry = { name: string; isDirectory: boolean; isSymlink: boolean }
export function entries(result: unknown): Entry[] {
  const values = Array.isArray(result) ? result : record(result) ? result.entries : undefined
  return records(values).flatMap((item) =>
    typeof item.name === 'string'
      ? [
          {
            name: item.name,
            isDirectory: item.isDirectory === true,
            isSymlink: item.isSymlink === true
          }
        ]
      : []
  )
}
export function language(path: string) {
  const types: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescriptreact',
    js: 'javascript',
    jsx: 'javascriptreact',
    json: 'json',
    py: 'python',
    rs: 'rust',
    go: 'go',
    sh: 'shellscript',
    md: 'markdown',
    css: 'css',
    html: 'html',
    yaml: 'yaml',
    yml: 'yaml',
    java: 'java',
    c: 'c',
    cpp: 'cpp'
  }
  return types[path.split('.').at(-1)?.toLowerCase() ?? ''] ?? 'plaintext'
}
